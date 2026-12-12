const byId = id => document.getElementById(id);
const fields = byId('fields');
const confirmation = byId('checked');
const upload = byId('upload');
const photo = byId('photo');
const viewer = byId('viewer');
const example = [
  {time:'08:30',name:'Средство Альфа'},
  {time:'14:15',name:'Средство Бета'},
  {time:'20:45',name:'Средство Гамма'}
];
let previews = [];
let confirmedRows = [];
let timer, recognition, zoom;
let demo = false;
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let canDictate = false;

async function checkSpeech() {
  try {
    if (!Speech?.available || !('processLocally' in Speech.prototype)) return;
    canDictate = await Speech.available({langs:['ru-RU'],processLocally:true}) === 'available';
    if (canDictate) {
      byId('voice-help').textContent = 'Для диктовки разрешите доступ к микрофону. Речь распознаётся на устройстве.';
      fields.querySelectorAll('.speak').forEach(button => button.hidden = false);
    }
  } catch { /* При недоступной локальной модели остаётся клавиатура. */ }
}

function stopSpeech() {
  if (recognition) {
    recognition.onresult = null;
    recognition.abort();
    recognition = null;
  }
}
function dictate(row) {
  stopSpeech();
  const status = row.querySelector('.voice-status');
  const input = row.querySelector('textarea');
  const error = 'Не удалось распознать речь. Введите текст вручную.';
  try {
    const speech = new Speech();
    speech.lang = 'ru-RU';
    speech.processLocally = true;
    if (!speech.processLocally) throw Error();
    recognition = speech;
    speech.onresult = event => {
      input.value = [input.value,event.results[0][0].transcript].join(' ').trim();
      input.dispatchEvent(new Event('input',{bubbles:true}));
      status.textContent = 'Сверьте текст с оригиналом.';
    };
    speech.onerror = () => { status.textContent = error; };
    speech.onend = () => {
      if (recognition === speech) recognition = null;
      if (status.textContent === 'Слушаю…') status.textContent = '';
    };
    status.textContent = 'Слушаю…';
    speech.start();
  } catch { status.textContent = error; }
}

function setStage(stage) {
  clearTimeout(timer);
  stopSpeech();
  byId('notice').textContent = '';
  for (const id of ['home','review','schedule']) byId(id).hidden = id !== stage;
  byId('restart').hidden = stage === 'home';
  byId(stage).querySelector('h1,h2').focus();
  window.scrollTo(0,0);
}

function resetCheck() {
  confirmation.checked = false;
  confirmation.disabled = !fields.children.length;
  byId('confirm').disabled = true;
  byId('warning').textContent = fields.children.length ? '' : 'Добавьте хотя бы один приём.';
}

function makeRow({time = '',name = '',uncertain = false,source = ''} = {}) {
  const row = byId('row').content.firstElementChild.cloneNode(true);
  row.querySelector('input').value = time;
  const text = row.querySelector('textarea');
  text.value = name;
  text.oninput = () => text.setCustomValidity('');
  if (uncertain) {
    row.classList.add('uncertain');
    row.querySelector('.reason').textContent = (time ? 'Проверьте строку' : 'Уточните время или уберите лишнюю строку') + ' «' + source + '»';
  }
  row.querySelector('.remove-row').onclick = () => {
    stopSpeech();
    row.remove();
    resetCheck();
  };
  row.querySelector('.speak').hidden = !canDictate;
  row.querySelector('.speak').onclick = () => dictate(row);
  return row;
}

function showReview(rows,mode) {
  demo = mode === 'demo';
  byId('original').hidden = mode === 'manual';
  byId('review-form').style.gridColumn = mode === 'manual' ? '1 / -1' : '';
  fields.replaceChildren(...rows.map(makeRow));
  resetCheck();
  setStage('review');
  checkSpeech();
}

function clearPlan() {
  previews.forEach(url => URL.revokeObjectURL(url));
  previews = [];
  photo.src = 'example.jpg';
  byId('large-photo').src = 'example.jpg';
  byId('pages').replaceChildren();
  byId('transcript').hidden = byId('page-picker').hidden = true;
  fields.replaceChildren();
  confirmedRows = [];
  byId('items').replaceChildren();
  byId('calendar-form').reset();
  byId('end-date').removeAttribute('min');
  byId('calendar').open = false;
  byId('fallback').value = '';
  for (const id of ['raw','caption','upload-status','copy-status','calendar-status']) byId(id).textContent = '';
}
byId('restart').onclick = () => { clearPlan(); setStage('home'); };
byId('demo').onclick = () => {
  clearPlan();
  byId('caption').textContent = 'Учебный лист с вымышленными назначениями';
  photo.alt = 'Учебный лист с тремя вымышленными назначениями';
  showReview(example,'demo');
};
byId('manual').onclick = () => { clearPlan(); showReview([{}],'manual'); };
byId('use-own').onclick = byId('next-upload').onclick = () => upload.click();
upload.onchange = async () => {
  const file = upload.files[0];
  if (!file) return;
  setStage('home');
  const status = text => { byId('upload-status').textContent = text; };
  const controls = ['use-own','demo','manual'].map(byId);
  controls.forEach(button => button.disabled = true);
  try {
    const {readDocument,reviewRows} = await import('./reader.js');
    const result = await readDocument(file,status);
    const rows = reviewRows(result.text);
    clearPlan();
    previews = result.previews;
    photo.src = previews[0];
    photo.alt = 'Загруженное назначение для сверки';
    byId('caption').textContent = rows.length
      ? 'Проверьте все страницы. Уберите заголовки и личные данные из расписания.'
      : 'Текст не удалось разобрать. Перенесите назначения вручную.';
    byId('pages').replaceChildren(...previews.map((url,i) => new Option(String(i+1),String(i))));
    byId('page-picker').hidden = previews.length < 2;
    byId('raw').textContent = result.text;
    byId('transcript').hidden = !result.text.trim();
    showReview(rows.length ? rows : [{}],'upload');
  } catch {
    status('Не удалось открыть документ. Выберите чёткое фото JPEG, PNG или PDF до 10 страниц без пароля и до 20 МБ. Можно ввести назначения вручную.');
    if (confirmedRows.length) {
      const back = document.createElement('button');
      back.textContent = 'К предыдущему расписанию';
      back.onclick = () => setStage('schedule');
      byId('upload-status').append(' ',back);
    }
  } finally {
    controls.forEach(button => button.disabled = false);
    upload.value = '';
  }
};
byId('pages').onchange = e => { photo.src = previews[Number(e.target.value)]; };
function setZoom(value) {
  zoom = value;
  byId('large-photo').style.width = zoom + '%';
  byId('smaller').disabled = zoom <= 100;
  byId('larger').disabled = zoom >= 400;
}
byId('zoom').onclick = () => {
  byId('large-photo').src = photo.src;
  setZoom(150);
  viewer.showModal();
  byId('large-photo').parentElement.scrollTo(0,0);
};
byId('larger').onclick = () => setZoom(zoom + 50);
byId('smaller').onclick = () => setZoom(zoom - 50);
byId('close').onclick = () => viewer.close();
byId('add-row').onclick = () => {
  fields.append(makeRow());
  resetCheck();
  fields.lastElementChild.querySelector('input').focus();
};
fields.oninput = resetCheck;
confirmation.onchange = () => { byId('confirm').disabled = !confirmation.checked || !fields.children.length; };
byId('edit').onclick = () => { resetCheck(); setStage('review'); };
byId('review-form').onsubmit = event => {
  event.preventDefault();
  if (!confirmation.checked || !fields.children.length) return;
  const rows = [];
  for (const row of fields.children) {
    const time = row.querySelector('input').value;
    const input = row.querySelector('textarea');
    const name = input.value.trim().replace(/\s+/gu,' ');
    const error = !name ? 'Укажите название.'
      : /\b\d{1,2}:\d{2}\b/.test(name) ? 'Укажите время отдельно. Для другого времени добавьте приём.'
      : rows.some(([t,n]) => t === time && n === name) ? 'Этот приём уже есть. Проверьте повтор.' : '';
    if (error) {
      input.setCustomValidity(error);
      input.reportValidity();
      input.setCustomValidity('');
      return;
    }
    rows.push([time,name]);
  }
  confirmedRows = rows.sort(([first], [second]) => first.localeCompare(second));
  byId('items').replaceChildren(...confirmedRows.map(([time,name]) => {
    const item = document.createElement('li');
    item.className = 'result-row';
    const clock = document.createElement('time');
    clock.dateTime = clock.textContent = time;
    const label = document.createElement('span');
    label.textContent = name;
    item.append(clock,label);
    return item;
  }));
  byId('open-day').hidden = !demo;
  byId('activation').textContent = demo
    ? 'Это учебное расписание. Напоминания не включены. Для своего плана загрузите лист врача.'
    : 'Сайт не включает напоминания автоматически. Подтвердите план в Telegram или добавьте его в свой календарь.';
  byId('fallback').hidden = byId('import').hidden = true;
  byId('copy-status').textContent = byId('calendar-status').textContent = '';
  const tooLong = rows.length > 16 || rows.some(([,name]) => [...name].length > 140);
  byId('copy').disabled = tooLong;
  if (tooLong) byId('copy-status').textContent = 'Бот принимает до 16 строк по 140 знаков без учёта времени. Проверьте длину строк или воспользуйтесь календарём.';
  setStage('schedule');
};

byId('alarm').onclick = () => {
  clearTimeout(timer);
  byId('notice').textContent = 'Пробный сигнал через пять секунд…';
  timer = setTimeout(() => {
    byId('notice').textContent = 'Тестовое напоминание · ' + confirmedRows[0].join(' · ');
  },5000);
};
byId('copy').onclick = async () => {
  const text = confirmedRows.map(row => row.join(' ')).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    byId('copy-status').textContent = 'Скопировано. Теперь вставьте текст в чат с ботом.';
    byId('fallback').hidden = true;
  } catch {
    byId('copy-status').textContent = 'Скопируйте выделенный текст вручную, затем вставьте в чат с ботом.';
    byId('fallback').hidden = false;
    byId('fallback').value = text;
    byId('fallback').select();
  }
  byId('import').hidden = false;
};
byId('calendar-form').onsubmit = async event => {
  event.preventDefault();
  try {
    const {calendarFile} = await import('./reader.js');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(calendarFile(confirmedRows,byId('start-date').value,byId('end-date').value));
    link.download = 'расписание.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),30000);
    byId('calendar-status').textContent = 'Файл подготовлен. Импортируйте его в календарь.';
  } catch { byId('calendar-status').textContent = 'Не удалось создать файл. Проверьте даты и повторите попытку.'; }
};
byId('start-date').oninput = () => {
  const end = byId('end-date');
  end.min = byId('start-date').value;
  if (!end.value || end.value < end.min) end.value = end.min;
};

// Только запуск с кнопки бота использует мост Telegram.
if (new URLSearchParams(location.search).get('app') === '1') {
  const bridge = document.createElement('script');
  bridge.src = 'https://telegram.org/js/telegram-web-app.js';
  bridge.onload = () => {
    const app = window.Telegram?.WebApp;
    if (!app?.sendData) return;
    app.ready();
    byId('copy').textContent = 'Передать черновик боту';
    document.querySelector('.transfer p').textContent =
      'В чат уйдут только сверенные строки. Бот уточнит даты и часовой пояс. Для включения напоминаний потребуется подтверждение.';
    const copyText = byId('copy').onclick;
    byId('copy').onclick = () => {
      const data = JSON.stringify({type:'schedule',rows:confirmedRows});
      if (new TextEncoder().encode(data).length > 4096) {
        byId('copy-status').textContent = 'Черновик слишком большой для передачи. Скопируйте его и вставьте в чат.';
        byId('copy').textContent = 'Скопировать расписание';
        byId('copy').onclick = copyText;
        return;
      }
      app.sendData(data);
    };
  };
  document.head.append(bridge);
}

byId('open-day').onclick = () => openDemoDay(confirmedRows);
