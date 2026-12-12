const asset = name => new URL('./reader/' + name, import.meta.url).href;

async function createReader() {
  const {default:Tesseract} = await import('./reader/tesseract.esm.min.js');
  return Tesseract.createWorker('rus', 1, {
    workerPath: asset('worker.min.js'), corePath: asset('tesseract-core-lstm.wasm.js'),
    langPath: asset(''), workerBlobURL: false, cacheMethod: 'none'
  });
}

export async function pdfPageText(page, ops) {
  try {
    if (ops) {
      const images = new Set(Object.entries(ops)
        .filter(([name]) => /^paint.*Image/.test(name)).map(([,code]) => code));
      const {fnArray} = await page.getOperatorList();
      if (fnArray.some(code => images.has(code))) return '';
    }
    const {items} = await page.getTextContent();
    const parts = [];
    for (const item of items) {
      if (typeof item.str !== 'string') continue;
      parts.push(item.str, item.hasEOL ? '\n' : ' ');
    }
    const text = parts.join('').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
    // Отдельный заголовок или номер страницы может сопровождать скан.
    const hasInstruction = [clock, dosePattern, frequencyPattern, durationPattern, conditionPattern]
      .some(pattern => text.match(pattern));
    if (!/\p{L}{3}/u.test(text) || !hasInstruction || /[\uFFFD\p{Co}\x00-\x09]/u.test(text)) return '';
    return text;
  } catch {
    return '';
  }
}

export async function readDocument(file, status) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw Error('Выберите непустой файл до 20 МБ.');
  const previews = [];
  let worker, pdf, image, ops;
  try {
    status('Открываем документ на устройстве…');
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const library = await import('./reader/pdf.min.mjs');
      ops = library.OPS;
      library.GlobalWorkerOptions.workerSrc = asset('pdf.worker.min.mjs');
      pdf = await library.getDocument({data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts:true}).promise;
      if (pdf.numPages > 10) throw Error('Для загрузки сохраните отдельно страницы назначений (до 10 страниц).');
    } else {
      image = new Image();
      image.src = URL.createObjectURL(file);
      await image.decode();
    }
    const text = [];
    const count = pdf?.numPages || 1;
    for (let i=1; i<=count; i++) {
      status('Распознаём страницу ' + i + ' из ' + count + '…');
      const canvas = document.createElement('canvas');
      let layer;
      if (pdf) {
        const page = await pdf.getPage(i);
        const base = page.getViewport({scale:1});
        const viewport = page.getViewport({scale:2000 / Math.max(base.width,base.height)});
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
        layer = await pdfPageText(page, ops);
        page.cleanup();
      } else {
        const scale = Math.min(1, 2400 / Math.max(image.naturalWidth,image.naturalHeight));
        canvas.width = Math.max(1, Math.round(image.naturalWidth*scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight*scale));
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      }
      const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
      if (!blob) throw Error('Не удалось прочитать страницу.');
      previews.push(URL.createObjectURL(blob));
      if (!layer) {
        worker ??= await createReader();
        layer = (await worker.recognize(canvas)).data.text;
      }
      text.push(layer.trim() || '[неразборчиво, страница ' + i + ']');
      canvas.width = canvas.height = 1;
    }
    return {previews, text:text.join('\n\n')};
  } catch (error) {
    previews.forEach(url=>URL.revokeObjectURL(url));
    throw error;
  } finally {
    if (image) URL.revokeObjectURL(image.src);
    if (worker) await worker.terminate();
    if (pdf) await pdf.destroy();
  }
}

const clock = /(?<![\p{L}\d.:])([01]?\d|2[0-3])([:.])([0-5]\d)(?![\p{L}\d:]|\.\d)/gu;
const dosePattern = /(?<![\d.,/])\d+(?:[.,/]\d+)?\s*(?:мкг|мг|г|мл|ед|таб(?:л|летк[аиу]?|леток)?\.?|капс(?:ул[аыу]?)?\.?|кап(?:ел[ья]|ли|лю|ля)?\.?|т\.?)(?!\p{L})/giu;
const frequencyPattern = /(?<!\d)\d+\s*(?:раз(?:а)?\s+в\s+(?:день|сутки)|р\.?\s*\/\s*(?:день|сутки|д))|каждые\s+\d+\s+час(?:а|ов)?|ежедневно|через день/giu;
const durationPattern = /\d+\s*(?:день|дня|дней|недел(?:ю|и|ь)|месяц(?:а|ев)?)(?!\p{L})|с \d{4}-\d\d-\d\d по \d{4}-\d\d-\d\d/giu;
const conditionPattern = /(?:за\s+\d+\s+мин(?:ут[ыа]?)?\.?\s+)?(?:до|после|во время)\s+(?:еды|пищи|завтрака|обеда|ужина)|натощак|перед сном|на ночь|при необходимости|по необходимости|по требованию/giu;

export function reviewRows(text) {
  return text.split(/[\r\n]+/).map(line => line.trim()).filter(Boolean).map(source => {
    // Отсеиваем дробные дозы до проверки количества времён в строке.
    const doseStarts = new Set([...source.matchAll(dosePattern)].map(dose => dose.index));
    const clocks = [...source.matchAll(clock)].filter(item =>
      item[2] === ':' || (!doseStarts.has(item.index) && !/^\s*%/.test(source.slice(item.index + item[0].length))));
    const match = clocks.length === 1 && clocks[0];
    let time = '', name = source;
    if (match) {
      const before = source.slice(0, match.index);
      const after = source.slice(match.index + match[0].length);
      if (match[2] === ':' || !before.trim() || /(?:^|\s)в\s*$/iu.test(before) || !after.trim()) {
        time = match[1].padStart(2, '0') + ':' + match[3];
        name = (before.replace(/(?:^|\s)в\s*$/iu, '') + ' ' + after).trim().replace(/\s+/g, ' ');
      }
    }
    const doses = name.match(dosePattern) || [];
    const frequencies = name.match(frequencyPattern) || [];
    const durations = name.match(durationPattern) || [];
    const conditions = name.match(conditionPattern) || [];
    const uncertain = !time || /^(печать|распечатано|дата при[её]ма|документ сформирован)/iu.test(source) || !/\p{L}/u.test(name) || /[?�]|неразборчиво|необходимости|по требованию|затем|далее|через день|каждые|\d\s*[-–—]\s*\d/iu.test(name)
      || doses.length > 1 || frequencies.length > 1 || durations.length > 1
      || parseInt(frequencies[0], 10) > 1;
    return {source, time, name, dose:doses.join(', '), frequency:frequencies.join(', '),
      duration:durations.join(', '), conditions:conditions.join(', '), uncertain};
  });
}

export function timedRows(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)\s+(.+)$/);
    if (match) rows.push([match[1].padStart(2,'0')+':'+match[2], match[3]]);
  }
  return rows;
}

export function calendarFile(rows, start, end) {
  const days = (Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000+1;
  if (!Number.isInteger(days) || days < 1) throw Error('Проверьте даты курса.');
  const stamp = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const body = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//List naznacheniy//RU','CALSCALE:GREGORIAN'];
  for (const [time, name] of rows) {
    const title = name.replace(/\\/g,'\\\\').replace(/[,;]/g,'\\$&').replace(/[\r\n]+/g,'\\n');
    body.push('BEGIN:VEVENT','UID:'+crypto.randomUUID()+'@list-naznacheniy','DTSTAMP:'+stamp,
      'DTSTART:'+start.replace(/-/g,'')+'T'+time.replace(':','')+'00','DURATION:PT1M','SUMMARY:'+title);
    if (days>1) body.push('RRULE:FREQ=DAILY;COUNT='+days);
    body.push('BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:PT0S','DESCRIPTION:'+title,'END:VALARM','END:VEVENT');
  }
  body.push('END:VCALENDAR');
  const encoder = new TextEncoder();
  const lines = [];
  for (const line of body) {
    let output='', size=0;
    for (const char of line) {
      const bytes=encoder.encode(char).length;
      if(size+bytes>75){lines.push(output); output=' '; size=1;}
      output+=char; size+=bytes;
    }
    lines.push(output);
  }
  return new Blob([lines.join('\r\n')+'\r\n'],{type:'text/calendar;charset=utf-8'});
}
