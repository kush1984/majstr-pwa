// The laser meter diagnostic page (public/laser-test.html). Plain browser JS, served as-is: an inline
// script would need its own hash in the CSP (public/_headers).
(function () {
  // Standard GATT services every device may answer, plus the Bosch GLM candidate to be confirmed on a
  // real device — Web Bluetooth only lets a page read services it named before the picker.
  var DEFAULT_SERVICES = [
    '02a6c0d0-0451-4000-b000-fb3210111989',
    'device_information',
    'battery_service',
  ];

  var $ = function (id) { return document.getElementById(id); };
  var logEl = $('log');
  var lines = [];
  var device = null;
  var writable = [];

  function stamp() {
    var d = new Date();
    return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
  }

  function log(text) {
    lines.push(stamp() + '  ' + text);
    logEl.textContent = lines.join('\n');
    logEl.scrollTop = logEl.scrollHeight;
  }

  function hex(view) {
    var out = [];
    for (var i = 0; i < view.byteLength; i++) out.push(view.getUint8(i).toString(16).padStart(2, '0'));
    return out.join(' ').toUpperCase();
  }

  function ascii(view) {
    var s = '';
    for (var i = 0; i < view.byteLength; i++) {
      var c = view.getUint8(i);
      s += c >= 32 && c < 127 ? String.fromCharCode(c) : '.';
    }
    return s;
  }

  // Every little-endian float32 in the frame that reads as a plausible distance (5 cm – 250 m). The
  // real layout comes from Bosch's spec or from these logs; this only makes the first look faster.
  function distances(view) {
    var found = [];
    for (var i = 0; i + 4 <= view.byteLength; i++) {
      var v = view.getFloat32(i, true);
      if (isFinite(v) && v >= 0.05 && v <= 250) found.push('@' + i + '=' + v.toFixed(4));
    }
    return found.length ? found.join(' ') : '—';
  }

  function describe(view) {
    return '[' + view.byteLength + ' B] ' + hex(view) + '  |' + ascii(view) + '|  float32 LE: ' + distances(view);
  }

  function setStatus(text) { $('status').textContent = text; }

  function props(p) {
    return ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate']
      .filter(function (k) { return p[k]; }).join(',');
  }

  function services() {
    return $('services').value.split('\n')
      .map(function (s) { return s.trim(); })
      .filter(Boolean)
      .map(function (s) { return /^[0-9a-f]{4}$/i.test(s) ? parseInt(s, 16) : s.toLowerCase(); });
  }

  async function connect() {
    try {
      device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: services() });
    } catch (e) {
      log('Вибір пристрою скасовано: ' + e.message);
      return;
    }
    log('Пристрій: "' + (device.name || '(без імені)') + '" id=' + device.id);
    device.addEventListener('gattserverdisconnected', function () {
      setStatus('звʼязок втрачено');
      log('Відʼєднано');
      $('disconnect').disabled = true;
      $('send').disabled = true;
    });
    setStatus('підключення…');
    try {
      var server = await device.gatt.connect();
      setStatus('підключено: ' + (device.name || device.id));
      $('disconnect').disabled = false;
      await explore(server);
    } catch (e) {
      setStatus('помилка');
      log('Помилка підключення: ' + e.message);
    }
  }

  async function explore(server) {
    var list;
    try {
      list = await server.getPrimaryServices();
    } catch (e) {
      log('Жодного з перелічених сервісів немає (' + e.message + '). Додайте UUID сервісу рулетки вище.');
      return;
    }
    writable = [];
    for (var s of list) {
      log('Сервіс ' + s.uuid);
      var chars = await s.getCharacteristics();
      for (var c of chars) {
        log('  характеристика ' + c.uuid + ' [' + props(c.properties) + ']');
        if (c.properties.read) {
          try { log('    читання: ' + describe(await c.readValue())); }
          catch (e) { log('    читання не вдалося: ' + e.message); }
        }
        if (c.properties.notify || c.properties.indicate) await listen(c);
        if (c.properties.write || c.properties.writeWithoutResponse) writable.push(c);
      }
    }
    var select = $('writeChar');
    select.innerHTML = '';
    writable.forEach(function (c, i) {
      var o = document.createElement('option');
      o.value = String(i);
      o.textContent = c.uuid;
      select.appendChild(o);
    });
    select.disabled = writable.length === 0;
    $('send').disabled = writable.length === 0;
    log('Готово. Зробіть замір на рулетці — кожен кадр зʼявиться тут.');
  }

  async function listen(c) {
    c.addEventListener('characteristicvaluechanged', function (event) {
      log('← ' + c.uuid.slice(0, 8) + ' ' + describe(event.target.value));
    });
    try {
      await c.startNotifications();
      log('    слухаю сповіщення');
    } catch (e) {
      log('    сповіщення не ввімкнулись: ' + e.message);
    }
  }

  async function send() {
    var c = writable[Number($('writeChar').value)];
    var clean = $('writeHex').value.replace(/[^0-9a-f]/gi, '');
    if (!c || clean.length === 0 || clean.length % 2 !== 0) {
      log('Команда: потрібна парна кількість hex-цифр');
      return;
    }
    var bytes = new Uint8Array(clean.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.substr(i * 2, 2), 16);
    try {
      if (c.properties.write) await c.writeValueWithResponse(bytes);
      else await c.writeValueWithoutResponse(bytes);
      log('→ ' + c.uuid.slice(0, 8) + ' ' + describe(new DataView(bytes.buffer)));
    } catch (e) {
      log('Надіслати не вдалося: ' + e.message);
    }
  }

  $('services').value = DEFAULT_SERVICES.join('\n');
  if (!navigator.bluetooth) {
    $('unsupported').classList.remove('hidden');
    $('connect').disabled = true;
  }
  log(navigator.userAgent);
  $('connect').addEventListener('click', function () { void connect(); });
  $('disconnect').addEventListener('click', function () {
    if (device && device.gatt.connected) device.gatt.disconnect();
  });
  $('send').addEventListener('click', function () { void send(); });
  $('mark').addEventListener('click', function () {
    var note = $('note').value.trim();
    if (note) log('=== ' + note + ' ===');
    $('note').value = '';
  });
  $('copy').addEventListener('click', function () {
    navigator.clipboard.writeText(lines.join('\n')).then(
      function () { log('(лог скопійовано)'); },
      function () { log('(не вдалося скопіювати — виділіть лог вручну)'); },
    );
  });
  $('clear').addEventListener('click', function () {
    lines = [];
    logEl.textContent = '';
  });
})();
