// Lector de tickets: OCR local, revisión manual y guardado compatible con la base existente.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  let rows = [];

  function message(value) {
    const el = $('receiptMsg');
    if (el) el.textContent = value;
  }
  function safe(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c =>
      ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function drawRows() {
    const host = $('receiptRows');
    if (!host) return;
    host.innerHTML = rows.map((r, i) =>
      '<article class="receipt-line">' +
      '<div class="two"><div><label>Producto</label><input data-i="' + i + '" data-k="name" value="' + safe(r.name) + '"></div>' +
      '<div><label>Cantidad</label><input data-i="' + i + '" data-k="qty" type="number" min="0.001" step="any" value="' + safe(r.qty) + '"></div></div>' +
      '<div class="two"><div><label>Precio línea (€)</label><input data-i="' + i + '" data-k="price" type="number" min="0" step="0.01" value="' + safe(r.price) + '"></div>' +
      '<div><label>Unidad / formato (opcional)</label><input data-i="' + i + '" data-k="unit" value="' + safe(r.unit || '') + '"></div></div>' +
      '<label><input type="checkbox" data-i="' + i + '" data-k="stock" ' + (r.stock ? 'checked' : '') + ' style="width:auto;min-height:auto"> Añadir al inventario al guardar</label>' +
      '<button type="button" class="alt" data-remove="' + i + '">Eliminar línea</button></article>'
    ).join('');
    host.querySelectorAll('[data-i]').forEach(el => el.addEventListener('change', () => {
      const i = Number(el.dataset.i), key = el.dataset.k;
      if (!rows[i]) return;
      rows[i][key] = key === 'stock' ? el.checked : el.value;
    }));
    host.querySelectorAll('[data-remove]').forEach(el => el.addEventListener('click', () => {
      rows.splice(Number(el.dataset.remove), 1);
      drawRows();
    }));
  }

  function parseAmount(line) {
    const matches = [...line.matchAll(/(?:^|[\s€])(\d{1,4}[,.]\d{2})(?=\s*€?\s*$)/g)];
    if (!matches.length) return null;
    return matches[matches.length - 1][1].replace(',', '.');
  }
  function parseLines(text) {
    const result = [];
    const ignored = /^(?:total|subtotal|iva|base imponible|descuento|ahorro|tarjeta|efectivo|cambio|gracias|lidl plus|art[ií]culos?|unidades?|fecha|hora|cajero|ticket|factura|operaci[oó]n|www\.|https?:|c\/|calle\b|avda?\.?\b|avenida\b|plaza\b|cp\b|tel[eé]fono\b|nif\b|cif\b)/i;
    const clean = value => value
      .replace(/[|_]+/g, ' ')
      .replace(/^[^A-Za-zÀ-ÿ0-9]+/, '')
      .replace(/\s+/g, ' ')
      .replace(/[.,:;]+$/, '')
      .trim();
    const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (ignored.test(line)) continue;

      let amount = parseAmount(line);
      let name = '';
      if (amount) {
        const normalized = amount.replace('.', ',');
        let cut = line.lastIndexOf(normalized);
        if (cut < 0) cut = line.lastIndexOf(amount);
        name = clean(line.slice(0, cut));
      } else {
        // En algunos tickets, nombre y precio aparecen en renglones consecutivos.
        const next = lines[i + 1] || '';
        const nextAmount = parseAmount(next);
        if (!nextAmount) continue;
        name = clean(line);
        amount = nextAmount;
        i++;
      }

      name = name.replace(/\b(?:EUR|EURO)\b/gi, '').trim();
      if (name.length < 3 || !/[A-Za-zÀ-ÿ]{2}/.test(name) || ignored.test(name)) continue;
      if (/^(?:pvp|precio|importe|cantidad|descripci[oó]n|lidl|mercadona|carrefour|aldi|bonpreu|consum|caprabo)$/i.test(name)) continue;
      if (/^\d{4,}\b/.test(name) || /\b\d{5}\b/.test(name)) continue;
      if (/^(?:c\/|calle\b|avda?\.?\b|avenida\b|plaza\b)/i.test(name)) continue;
      if (result.some(x => x.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) continue;
      result.push({name, qty:1, price:amount, unit:'', stock:false});
    }
    return result;
  }
  async function loadOCR() {
    if (window.Tesseract) return window.Tesseract;
    message('Conectando con el lector OCR…');
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('No se pudo cargar el lector OCR. Comprueba la conexión e inténtalo otra vez.'));
      document.head.appendChild(script);
    });
    if (!window.Tesseract) throw new Error('El lector OCR no se ha iniciado correctamente.');
    return window.Tesseract;
  }

  async function improveImage(file) {
    if (!window.createImageBitmap) return file;
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const maxSide = 2600;
      const scale = Math.min(2.5, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.filter = 'grayscale(1) contrast(1.35) brightness(1.08)';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } catch (_) {
      return file;
    } finally {
      if (bitmap) bitmap.close();
    }
  }

  async function scan() {
    const button = $('scanReceipt');
    const fileInput = $('receiptImage');
    const file = fileInput && fileInput.files && fileInput.files[0];
    if (!file) {
      message('Primero haz la foto o selecciona una imagen del ticket.');
      return;
    }
    if (button) button.disabled = true;
    try {
      message('Preparando la fotografía…');
      const T = await loadOCR();
      const image = await improveImage(file);
      message('Leyendo el ticket. La primera vez puede tardar un poco…');
      const result = await T.recognize(image, 'spa', {
        logger: info => {
          if (info && info.status === 'recognizing text') {
            message('Reconociendo texto: ' + Math.round((info.progress || 0) * 100) + '%');
          } else if (info && info.status === 'loading language traineddata') {
            message('Descargando el idioma español…');
          }
        }
      });
      const text = result && result.data ? (result.data.text || '') : '';
      $('receiptRaw').textContent = text || '(No se ha podido extraer texto de la imagen.)';
      if (!text.trim()) {
        message('No se ha reconocido texto. Prueba otra foto, con el ticket plano, entero y bien iluminado.');
        return;
      }

      const date = text.match(/\b(\d{2})[/. -](\d{2})[/. -](\d{4})\b/);
      if (date && $('receiptDate') && !$('receiptDate').value) {
        $('receiptDate').value = date[3] + '-' + date[2] + '-' + date[1];
      }
      const totals = [...text.matchAll(/(?:TOTAL\s+A\s+PAGAR|IMPORTE\s+TOTAL|TOTAL)[^\d]{0,20}(\d{1,4}[,.]\d{2})/gi)];
      if (totals.length && $('receiptTotal')) $('receiptTotal').value = totals[totals.length - 1][1].replace(',', '.');
      const discount = text.match(/(?:DESCUENTO|AHORRO|LIDL\s*PLUS)[^\d]{0,25}[- ]?(\d{1,3}[,.]\d{2})/i);
      if (discount && $('receiptDiscount')) $('receiptDiscount').value = discount[1].replace(',', '.');

      rows = parseLines(text);
      drawRows();
      message(rows.length
        ? 'Lectura terminada: ' + rows.length + ' posibles productos. Comprueba nombres y precios antes de guardar.'
        : 'He leído el ticket, pero no he separado los productos. Puedes añadirlos manualmente; el texto completo aparece abajo.');
    } catch (error) {
      console.error('Error leyendo ticket:', error);
      message((error && error.message) ? error.message : 'Ha ocurrido un error al leer el ticket. Inténtalo de nuevo.');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function addLine() {
    rows.push({name:'', qty:1, price:'', unit:'', stock:false});
    drawRows();
  }
  function saveReceipt() {
    const store = $('receiptStore').value.trim();
    const date = $('receiptDate').value;
    const total = Number($('receiptTotal').value);
    const discount = Number($('receiptDiscount').value || 0);
    if (!date || !Number.isFinite(total) || total < 0) {
      message('Indica una fecha y un total válido antes de guardar.');
      return;
    }
    const valid = rows.filter(r => String(r.name || '').trim() && Number(r.qty) > 0 && Number(r.price) >= 0);
    if (!valid.length) {
      message('Añade al menos una línea con producto y precio.');
      return;
    }
    db.receipts = db.receipts || [];
    db.receipts.push({
      id: uid(), store, date, total, discount,
      lines: valid.map(r => ({...r, name:String(r.name).trim(), qty:Number(r.qty), price:Number(r.price), stock:!!r.stock}))
    });
    for (const line of db.receipts[db.receipts.length - 1].lines) {
      if (!line.stock) continue;
      const name = line.name;
      let product = db.products.find(p => norm(p.name) === norm(name));
      if (!product) {
        product = {id:uid(), name, cat:'Alimentación', loc:'Despensa', unit:line.unit || 'unidades', min:0, target:0};
        db.products.push(product);
      }
      const qty = Number(line.qty);
      db.lots.push({id:uid(), pid:product.id, qty, initial:qty, date, expiry:'', etype:'Consumo preferente', cost:Number(line.price), origin:'Compra'});
      db.moves.push({id:uid(), pid:product.id, date, qty, reason:'Entrada: Compra'});
      if (db.shopDone) delete db.shopDone[product.id];
      if (db.snooze) delete db.snooze[product.id];
    }
    if (save()) {
      message('Ticket guardado en el historial de gastos.');
      rows = [];
      drawRows();
      $('receiptImage').value = '';
      $('receiptRaw').textContent = '';
      renderReceipts();
    }
  }
  function renderReceipts() {
    const host = $('receiptHistory');
    if (!host || typeof db === 'undefined') return;
    const list = (db.receipts || []).slice().sort((a,b) => b.date.localeCompare(a.date));
    host.innerHTML = list.map(x =>
      '<article><strong>' + safe(x.store || 'Tienda sin indicar') + '</strong><div>' +
      safe(x.date) + ' · ' + Number(x.total).toFixed(2) + ' €' +
      (x.discount ? ' · Descuento ' + Number(x.discount).toFixed(2) + ' €' : '') +
      '</div><small>' + x.lines.length + ' líneas: ' + x.lines.map(l => safe(l.name)).join(', ') +
      '</small></article>'
    ).join('') || '<p>Aún no hay tickets guardados.</p>';
  }

  window.addEventListener('load', function () {
    if (!$('scanReceipt')) return;
    $('scanReceipt').addEventListener('click', scan);
    $('addReceiptLine').addEventListener('click', addLine);
    $('saveReceipt').addEventListener('click', saveReceipt);
    renderReceipts();
    if (typeof window.render === 'function') {
      const originalRender = window.render;
      window.render = function () {
        originalRender.apply(this, arguments);
        renderReceipts();
      };
    }
  });
})();