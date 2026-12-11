const asset = name => new URL('./reader/' + name, import.meta.url).href;

export async function readDocument(file, status) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw Error('Выберите непустой файл до 20 МБ.');
  const previews = [];
  let worker, pdf, image;
  try {
    status('Открываем документ на устройстве…');
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const library = await import('./reader/pdf.min.mjs');
      library.GlobalWorkerOptions.workerSrc = asset('pdf.worker.min.mjs');
      pdf = await library.getDocument({data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts:true}).promise;
      if (pdf.numPages > 10) throw Error('Для загрузки сохраните отдельно страницы назначений (до 10 страниц).');
    } else {
      image = new Image();
      image.src = URL.createObjectURL(file);
      await image.decode();
    }
    const {default:Tesseract} = await import('./reader/tesseract.esm.min.js');
    worker = await Tesseract.createWorker('rus', 1, {
      workerPath: asset('worker.min.js'), corePath: asset('tesseract-core-lstm.wasm.js'),
      langPath: asset(''), workerBlobURL: false, cacheMethod: 'none'
    });
    const text = [];
    const count = pdf?.numPages || 1;
    for (let i=1; i<=count; i++) {
      status('Распознаём страницу ' + i + ' из ' + count + '…');
      const canvas = document.createElement('canvas');
      if (pdf) {
        const page = await pdf.getPage(i);
        const base = page.getViewport({scale:1});
        const viewport = page.getViewport({scale:2000 / Math.max(base.width,base.height)});
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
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
      const result = await worker.recognize(canvas);
      text.push(result.data.text);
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
