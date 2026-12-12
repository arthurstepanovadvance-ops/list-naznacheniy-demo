// Пробные действия работают с отдельной копией сверенных строк.
function openDemoDay(rows) {
  const dialog = document.getElementById('day');
  const list = document.getElementById('day-list');
  const title = document.getElementById('day-heading');
  const status = document.getElementById('day-status');
  const tabs = [...dialog.querySelectorAll('nav button')];
  const items = rows.map(([time, name]) => ({time, name, paused:false, taken:false}));
  const history = [];

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function action(label, handler) {
    const button = element('button', label);
    button.type = 'button';
    button.onclick = handler;
    return button;
  }

  function edit(item, controls) {
    const form = document.createElement('form');
    const input = document.createElement('input');
    input.type = 'time';
    input.setAttribute('aria-label', 'Новое время для ' + item.name);
    input.value = item.time;
    input.required = true;
    input.oninput = () => input.setCustomValidity('');
    form.onsubmit = event => {
      event.preventDefault();
      if (items.some(other => other !== item && other.time === input.value && other.name === item.name)) {
        input.setCustomValidity('Такой приём уже есть.');
        input.reportValidity();
        return;
      }
      item.time = input.value;
      render(1, 'Время изменено на ' + item.time);
    };
    form.append(input, element('button','Сохранить'), action('Отмена', () => render(1)));
    controls.replaceChildren(form);
    input.focus();
  }

  function render(section, message = '') {
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(index === section)));
    list.replaceChildren();
    status.textContent = message;
    if (section === 2) {
      title.textContent = 'История отметок';
      for (const entry of history) list.append(element('article',entry));
      if (!history.length) list.append(element('p','Здесь появятся отметки за сегодня.'));
      return;
    }
    const active = items.filter(item => !item.paused);
    const visible = section === 0 ? active : [...items];
    const count = active.filter(item => item.taken).length;
    title.textContent = section === 0 ? 'Отмечено ' + count + ' из ' + active.length : 'Мои назначения';
    if (!visible.length) list.append(element('p','Все напоминания на паузе.'));
    for (const item of visible.sort((a,b) => a.time.localeCompare(b.time))) {
      const row = document.createElement('article');
      const controls = document.createElement('div');
      row.append(element('time',item.time),element('strong',item.name),controls);
      if (item.taken) {
        controls.append(element('span','Принято'));
      } else if (section === 0) {
        controls.append(action('Принял', () => {
          item.taken = true;
          history.unshift(item.time + ' · ' + item.name + ' · Принято');
          render(0, 'Отметка сохранена в учебной истории.');
        }));
      } else {
        controls.append(action(item.paused ? 'Возобновить' : 'Пауза', () => {
          item.paused = !item.paused;
          render(1, item.paused ? 'Напоминание на паузе.' : 'Напоминание возобновлено.');
        }));
        if (!item.paused) controls.append(action('Изменить время', () => edit(item,controls)));
      }
      list.append(row);
    }
  }

  tabs.forEach((tab,index) => { tab.onclick = () => render(index); });
  document.getElementById('close-day').onclick = () => dialog.close();
  dialog.onclose = () => {
    list.replaceChildren();
    tabs.forEach(tab => { tab.onclick = null; });
    dialog.onclose = null;
  };
  render(0);
  dialog.showModal();
  dialog.scrollTop = 0;
}
