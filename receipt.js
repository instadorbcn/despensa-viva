// Despensa Viva · lector semiautomático de tickets v2
// Reconstruye filas con la geometría del OCR; nunca añade productos sin confirmación.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  let rows = [];
  let lastUnmatched = [];

  function message(value) { const el = $('receiptMsg'); if (el) el.textContent = value; }
  function safe(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c =>
      ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function drawRows() {
    const host = $('receiptRows');
    if (!host) return;
    host.innerHTML = rows.map((r, i) =>
      '<article class="receipt-line">' +
      '<div class="row"><strong class="grow">Línea ' + (i + 1) + '</strong>' +
      (r.confidence != null ? '<small class="' + (r.confidence < 65 ? 'warn' : 'muted') + '">Lectura OCR: ' + Math.round(r.confidence) + '%</small>' : '') + '</div>' +
      '<label>Producto</label><input data-i="' + i + '" data-k="name" value="' + safe(r.name) + '" autocomplete="off">' +
      '<div class="two"><div><label>Precio línea (€)</label><input data-i="' + i + '" data-k="price" type="number" min="0" step="0.01" value="' + safe(r.price) + '"></div>' +
      '<div><label>Cantidad</label><input data-i="' + i + '" data-k="qty" type="number" min="0.001" step="any" value="' + safe(r.qty) + '"></div></div>' +
      '<label>Tipo de producto</label><select data-i="' + i + '" data-k="category">' +
      ['Alimentación','Limpieza','Higiene','Otros'].map(v => '<option' + ((r.category || 'Alimentación') === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
      '<label>Unidad / formato (opcional)</label><input data-i="' + i + '" data-k="unit" value="' + safe(r.unit || '') + '" placeholder="unidades, pack de 6…">' +
      '<div class="two"><div><label>Fecha de caducidad / consumo preferente</label><input data-i="' + i + '" data-k="expiry" type="date" value="' + safe(r.expiry || '') + '"' + ((r.category || 'Alimentación') === 'Alimentación' ? '' : ' disabled') + '></div>' +
      '<div><label>Tipo de fecha</label><select data-i="' + i + '" data-k="etype"' + ((r.category || 'Alimentación') === 'Alimentación' ? '' : ' disabled') + '><option' + ((r.etype || 'Caducidad') === 'Caducidad' ? ' selected' : '') + '>Caducidad</option><option' + (r.etype === 'Consumo preferente' ? ' selected' : '') + '>Consumo preferente</option></select></div></div>' +
      '<small>' + ((r.category || 'Alimentación') === 'Alimentación' ? 'Para añadir alimentos al inventario, indica su fecha. Así podremos avisarte y priorizar los que caduquen antes.' : 'Los productos de limpieza no necesitan fecha de caducidad en el inventario.') + '</small>' +
      '<label><input type="checkbox" data-i="' + i + '" data-k="stock" ' + (r.stock ? 'checked' : '') + ' style="width:auto;min-height:auto"> Añadir al inventario al guardar</label>' +
      '<button type="button" class="alt" data-remove="' + i + '">Eliminar línea</button></article>'
    ).join('');
    host.querySelectorAll('[data-i]').forEach(el => el.addEventListener('change', () => {
      const i = Number(el.dataset.i), key = el.dataset.k;
      if (!rows[i]) return;
      rows[i][key] = key === 'stock' ? el.checked : el.value;
      if (key === 'category') {
        if (el.value !== 'Alimentación') { rows[i].expiry = ''; rows[i].etype = 'Caducidad'; }
        drawRows();
      }
    }));
    host.querySelectorAll('[data-remove]').forEach(el => el.addEventListener('click', () => {
      rows.splice(Number(el.dataset.remove), 1); drawRows();
    }));
  }

  function normalizeLine(s) {
    return String(s || '').replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function isNoise(s) {
    const t = normalizeLine(s).toLocaleLowerCase('es');
    if (!t || /^[\d\s.,:/€-]+$/.test(t)) return true;
    return /^(?:total|tota|subtotal|iva|base imponible|descuento|ahorro|tarjeta|efectivo|cambio|gracias|lidl\s*plus|promo|art[ií]culos?|unidades?|fecha|hora|cajero|ticket|factura|operaci[oó]n|www\.|https?:|calle\b|avda?\.?\b|avenida\b|plaza\b|c[oó]digo|tel[eé]fono\b|nif\b|cif\b|comercio\b|num\.?\s|m[eé]todo de pago|venta\b|recibo\b|atenci[oó]n|devoluci[oó]n|ahorro total|con\s+lidl|lidl\s*pay|lidl\s+pay|caja\b|importe\b|l[eí]nea\b)\b/i.test(t) ||
      /\b(?:total\s+a\s+pagar|importe\s+total|lidl\s*plus|promo\s+lidl|recibo\s+para|ahorro\s+total|m[eé]todo\s+de\s+pago)\b/i.test(t) ||
      /^\d{4,6}\s+[a-záéíóúñ]/i.test(t) ||
      /^(?:[-—–|:;,.]+\s*)+$/.test(t);
  }

  function buildOCRLines(data) {
    // El texto plano de Tesseract conserva los saltos de línea reales del ticket.
    // Se prioriza frente a cajas que en algunos móviles agrupan bloques incorrectamente.
    const raw = String(data && data.text || '');
    const textLines = raw.split(/\r?\n/).map(text => ({text:normalizeLine(text),confidence:null,top:0,left:0})).filter(x=>x.text);
    if (textLines.length > 1) return textLines;

    if (data && Array.isArray(data.lines) && data.lines.length > 1) {
      return data.lines.map(line => ({
        text: normalizeLine(line.text),
        confidence: Number.isFinite(line.confidence) ? line.confidence : null,
        top: line.bbox && Number.isFinite(line.bbox.y0) ? line.bbox.y0 : 0,
        left: line.bbox && Number.isFinite(line.bbox.x0) ? line.bbox.x0 : 0
      })).filter(x => x.text);
    }
    if (data && Array.isArray(data.words) && data.words.length) {
      const groups = new Map();
      data.words.forEach(w => {
        const key = [w.block_num, w.par_num, w.line_num].join('-');
        if (!groups.has(key)) groups.set(key, {words:[], top:w.bbox ? w.bbox.y0 : 0, left:w.bbox ? w.bbox.x0 : 0});
        groups.get(key).words.push(w);
      });
      const wordLines = Array.from(groups.values()).map(g => ({
        text: normalizeLine(g.words.sort((a,b) => (a.bbox?.x0 || 0) - (b.bbox?.x0 || 0)).map(w => w.text).join(' ')),
        confidence: g.words.reduce((a,w) => a + (Number(w.confidence) || 0), 0) / g.words.length,
        top:g.top, left:g.left
      })).sort((a,b) => a.top-b.top || a.left-b.left);
      if (wordLines.length) return wordLines.filter(x => x.text);
    }
    return textLines;
  }

  function parseLines(data) {
    const allLines = buildOCRLines(data);
    const found = [];
    const unmatched = [];

    // En tickets Lidl, la zona de artículos está entre los datos fiscales de cabecera
    // y el primer total. Esto evita convertir dirección, pago y publicidad en productos.
    let start = 0;
    const nifIndex = allLines.findIndex(x => /\b(?:NIF|CIF)\b/i.test(x.text));
    if (nifIndex >= 0) start = nifIndex + 1;
    const totalIndex = allLines.findIndex((x,i) => i >= start && /^(?:TOTA(?:L)?\b|TOTAL\b|SUBTOTAL\b|IMPORTE\b|LIDL\s*PAY\b)/i.test(x.text));
    let end = totalIndex >= 0 ? totalIndex : allLines.length;

    // Si hay cabecera reconocible, no procesar lo que queda fuera de la zona de artículos.
    const section = allLines.slice(start,end);
    const hasHeader = nifIndex >= 0;
    const candidateLines = hasHeader ? section : allLines;

    function add(name, price, qty, confidence) {
      const clean = tidyName(name);
      if (clean.length < 3 || !/[A-Za-zÀ-ÿ]{2}/.test(clean) || isNoise(clean)) return null;
      const row = {name:clean, qty:qty || 1, price:price || '', unit:'', category:'Alimentación', expiry:'', etype:'Caducidad', stock:false, confidence};
      found.push(row);
      return row;
    }

    let lastProduct = null;
    for (const item of candidateLines) {
      const line = normalizeLine(item.text);
      if (!line || isNoise(line)) continue;
      if (/\b(?:promo|lidl\s*plus|con\s+lidl)\b/i.test(line)) continue;

      const unit = line.match(/^(\d+(?:[,.]\d+)?)\s*[x×]\s*(\d{1,3}[,.]\d{2})\s*(?:EUR|€)?(?:\s|$)/i);
      if (unit) {
        const qty = Number(unit[1].replace(',', '.'));
        const unitPrice = Number(unit[2].replace(',', '.'));
        if (lastProduct && !lastProduct.price) {
          lastProduct.qty = qty;
          lastProduct.price = (qty * unitPrice).toFixed(2);
          if (item.confidence != null && lastProduct.confidence != null) lastProduct.confidence = Math.min(lastProduct.confidence, item.confidence);
        }
        continue;
      }

      // Precio únicamente si aparece con dos decimales legibles al final del renglón.
      const amount = line.match(/(?:^|\s)(\d{1,4})\s*[,.\/，]\s*(\d{2})(?:\s*€|\s*EUR)?\s*$/i);
      if (amount) {
        const price = Number(amount[1] + '.' + amount[2]).toFixed(2);
        const name = tidyName(line.slice(0, amount.index));
        if (name && !isNoise(name)) lastProduct = add(name, price, quantityFrom(line), item.confidence) || lastProduct;
        continue;
      }

      // En la sección de artículos, cada renglón textual es un candidato independiente.
      const clean = tidyName(line);
      if (clean && !isNoise(clean) && /[A-Za-zÀ-ÿ]{2}/.test(clean)) {
        lastProduct = add(clean, '', quantityFrom(line), item.confidence) || lastProduct;
      }
    }
    lastUnmatched = unmatched;
    return found;
  }
  function moneyAtEnd(s) {
    // Solo acepta un importe al final de la fila; evita confundir códigos y cantidades con precios.
    const m = String(s).match(/(?:^|\s)(\d{1,4})\s*[,.\/，]\s*(\d{2})(?:\s*€)?\s*$/);
    if (!m) return null;
    return { value: Number(m[1] + '.' + m[2]).toFixed(2), index: m.index + m[0].search(/\d/) };
  }
  function quantityFrom(s) {
    const m = String(s).match(/(?:^|\s)(\d+(?:[,.]\d+)?)\s*[xX×]\s*\d{1,3}[,.\/，]\s*\d{2}/);
    return m ? Number(m[1].replace(',', '.')) : 1;
  }
  function tidyName(s) {
    return normalizeLine(s)
      .replace(/^[^A-Za-zÀ-ÿ0-9]+/, '')
      .replace(/\s+(?:PVP|PRECIO)$/i, '')
      .replace(/[\s:;,.€-]+$/g, '')
      .replace(/\b(?:EUR|EURO)\b/gi, '')
      .trim();
  }
  function buildOCRLines(data) {
    // Prioriza la geometría de palabras cuando el OCR devuelve una única línea enorme.
    if (data && Array.isArray(data.words) && data.words.length) {
      const groups = new Map();
      data.words.forEach(w => {
        const key = [w.block_num, w.par_num, w.line_num].join('-');
        if (!groups.has(key)) groups.set(key, {words:[], top:w.bbox ? w.bbox.y0 : 0, left:w.bbox ? w.bbox.x0 : 0});
        groups.get(key).words.push(w);
      });
      const wordLines = Array.from(groups.values()).map(g => ({
        text: normalizeLine(g.words.sort((a,b) => (a.bbox?.x0 || 0) - (b.bbox?.x0 || 0)).map(w => w.text).join(' ')),
        confidence: g.words.reduce((a,w) => a + (Number(w.confidence) || 0), 0) / g.words.length,
        top:g.top, left:g.left
      })).sort((a,b) => a.top-b.top || a.left-b.left);
      if (wordLines.length > 1) return wordLines.filter(x => x.text);
    }
    if (data && Array.isArray(data.lines) && data.lines.length > 1) {
      return data.lines.map(line => ({
        text: normalizeLine(line.text),
        confidence: Number.isFinite(line.confidence) ? line.confidence : null,
        top: line.bbox && Number.isFinite(line.bbox.y0) ? line.bbox.y0 : 0,
        left: line.bbox && Number.isFinite(line.bbox.x0) ? line.bbox.x0 : 0
      })).filter(x => x.text);
    }
    // Si Tesseract entrega el texto completo con saltos, no lo tratamos como una sola fila.
    const raw = String(data && data.text || '');
    const textLines = raw.split(/\r?\n/).map(text => ({text:normalizeLine(text),confidence:null,top:0,left:0})).filter(x=>x.text);
    if (textLines.length > 1) return textLines;
    if (data && Array.isArray(data.lines) && data.lines.length) {
      return data.lines.map(line => ({text:normalizeLine(line.text),confidence:Number.isFinite(line.confidence) ? line.confidence : null,top:line.bbox?.y0 || 0,left:line.bbox?.x0 || 0})).filter(x=>x.text);
    }
    return textLines;
  }

  function parseLines(data) {
    const lines = buildOCRLines(data);
    const found = [];
    const unmatched = [];
    let lastProduct = null;

    function add(name, price, qty, confidence) {
      const clean = tidyName(name);
      if (clean.length < 2 || !/[A-Za-zÀ-ÿ]{2}/.test(clean) || isNoise(clean)) return null;
      const row = {name:clean, qty:qty || 1, price:price || '', unit:'', category:'Alimentación', expiry:'', etype:'Caducidad', stock:false, confidence};
      found.push(row);
      lastProduct = row;
      return row;
    }

    for (const item of lines) {
      const line = normalizeLine(item.text);
      if (!line || isNoise(line)) continue;

      // Detalle de cantidad/precio unitario: "2X 1,75 EUR UN" => 3,50 €.
      const unit = line.match(/^(\d+(?:[,.]\d+)?)\s*[x×]\s*(\d{1,3}[,.]\d{2})\s*(?:EUR|€)?(?:\s|$)/i);
      if (unit) {
        const qty = Number(unit[1].replace(',', '.'));
        const unitPrice = Number(unit[2].replace(',', '.'));
        if (lastProduct && !lastProduct.price) {
          lastProduct.qty = qty;
          lastProduct.price = (qty * unitPrice).toFixed(2);
          if (item.confidence != null && lastProduct.confidence != null) lastProduct.confidence = Math.min(lastProduct.confidence, item.confidence);
        } else {
          unmatched.push(line);
        }
        continue;
      }

      // Precio al final de la misma línea. No inferimos decimales si el OCR los ha perdido.
      const amount = line.match(/(?:^|\s)(\d{1,4})\s*[,.\/，]\s*(\d{2})(?:\s*€|\s*EUR)?\s*$/i);
      if (amount) {
        const price = Number(amount[1] + '.' + amount[2]).toFixed(2);
        const name = tidyName(line.slice(0, amount.index));
        if (name && !isNoise(name)) add(name, price, 1, item.confidence);
        else if (lastProduct && !lastProduct.price) lastProduct.price = price;
        else unmatched.push(line);
        continue;
      }

      // Cada renglón de producto se mantiene separado. Nunca concatenamos una lista
      // entera de descripciones por esperar a que aparezca un importe.
      const clean = tidyName(line);
      if (clean && !isNoise(clean) && /[A-Za-zÀ-ÿ]{2}/.test(clean)) {
        const row = add(clean, '', quantityFrom(line), item.confidence);
        if (!row) unmatched.push(line);
      }
    }

    lastUnmatched = unmatched;
    return found;
  }
  async function loadOCR() {
    if (window.Tesseract) return window.Tesseract;
    message('Cargando el motor OCR…');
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
      const maxSide = 2800;
      const scale = Math.min(2.5, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.filter = 'grayscale(1) contrast(1.3) brightness(1.06)';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } catch (_) { return file; }
    finally { if (bitmap) bitmap.close(); }
  }
  function fillReceiptMetadata(text) {
    const date = text.match(/\b(\d{2})[/. -](\d{2})[/. -](\d{4})\b/);
    if (date && $('receiptDate') && !$('receiptDate').value) $('receiptDate').value = date[3] + '-' + date[2] + '-' + date[1];
    // No adivinar el total a partir de cualquier cifra: solo etiquetas inequívocas.
    const totalPatterns = [
      /(?:TOTAL\s+A\s+PAGAR|IMPORTE\s+TOTAL)[^\d]{0,30}(\d{1,4}[,.]\d{2})/i,
      /^\s*TOTAL\s*(?:EUR|€)?\s*[:\-]?\s*(\d{1,4}[,.]\d{2})\s*$/im
    ];
    let total = null;
    for (const pattern of totalPatterns) { const m = text.match(pattern); if (m) { total = m[1]; break; } }
    if (total && $('receiptTotal') && !$('receiptTotal').value) $('receiptTotal').value = total.replace(',', '.');
    // Lidl Plus no es necesariamente un descuento: solo aceptar una etiqueta explícita.
    const discount = text.match(/(?:DESCUENTO|AHORRO(?:\s+TOTAL)?)[^\d]{0,25}[- ]?(\d{1,3}[,.]\d{2})/i);
    if (discount && $('receiptDiscount') && (!$('receiptDiscount').value || $('receiptDiscount').value === '0')) $('receiptDiscount').value = discount[1].replace(',', '.');
    if ($('receiptStore') && !$('receiptStore').value) {
      const head = text.slice(0, 800);
      const store = head.match(/\b(LIDL|MERCADONA|CARREFOUR|ALDI|DIA|CONSUM|BONPREU|CAPRABO|EROSKI)\b/i);
      if (store) $('receiptStore').value = store[1].toUpperCase();
    }
  }

  async function scan() {
    const button = $('scanReceipt');
    const file = $('receiptImage') && $('receiptImage').files && $('receiptImage').files[0];
    if (!file) { message('Primero haz la foto o selecciona una imagen del ticket.'); return; }
    if (button) button.disabled = true;
    try {
      message('Preparando la fotografía…');
      const T = await loadOCR();
      const image = await improveImage(file);
      message('Leyendo el ticket y localizando sus filas…');
      const result = await T.recognize(image, 'spa', {
        logger: info => {
          if (info && info.status === 'recognizing text') message('Reconociendo texto: ' + Math.round((info.progress || 0) * 100) + '%');
          else if (info && info.status === 'loading language traineddata') message('Preparando el idioma español…');
        }
      });
      const data = result && result.data ? result.data : {};
      const text = data.text || '';
      $('receiptRaw').textContent = text || '(No se ha podido extraer texto de la imagen.)';
      if (!text.trim()) { message('No se ha reconocido texto. Prueba otra foto, con el ticket plano, entero y bien iluminado.'); return; }
      fillReceiptMetadata(text);
      rows = parseLines(data);
      drawRows();
      const low = rows.filter(r => r.confidence != null && r.confidence < 65).length;
      message(rows.length
        ? 'He separado ' + rows.length + ' posibles líneas de producto. Revisa nombres y precios; ' + (low ? low + ' tienen lectura poco segura.' : ' ninguna se ha añadido todavía al inventario.') 
        : 'He leído el ticket, pero no he podido separar productos con seguridad. No he inventado líneas: puedes añadirlas manualmente y consultar el texto reconocido.');
    } catch (error) {
      console.error('Error leyendo ticket:', error);
      message(error && error.message ? error.message : 'Ha ocurrido un error al leer el ticket. Inténtalo de nuevo.');
    } finally { if (button) button.disabled = false; }
  }
  function addLine() { rows.push({name:'',qty:1,price:'',unit:'',category:'Alimentación',expiry:'',etype:'Caducidad',stock:false,confidence:null}); drawRows(); }

  function saveReceipt() {
    const store = $('receiptStore').value.trim(), date = $('receiptDate').value;
    const total = Number($('receiptTotal').value), discount = Number($('receiptDiscount').value || 0);
    if (!date || !Number.isFinite(total) || total <= 0) { message('Indica una fecha y un total válido mayor que cero antes de guardar.'); return; }
    const named = rows.filter(r => String(r.name || '').trim() && Number(r.qty) > 0);
    const missingPrice = named.filter(r => String(r.price == null ? '' : r.price).trim() === '' || !Number.isFinite(Number(r.price)) || Number(r.price) < 0);
    if (missingPrice.length) { message('Hay ' + missingPrice.length + ' línea(s) sin precio válido. Complétalas o elimínalas antes de guardar.'); return; }
    const missingExpiry = named.filter(r => r.stock && (r.category || 'Alimentación') === 'Alimentación' && !r.expiry);
    if (missingExpiry.length) { message('Indica la fecha de caducidad o consumo preferente de los alimentos que vas a añadir al inventario.'); return; }
    if (!named.length) { message('Añade al menos una línea con producto y precio.'); return; }
    db.receipts = db.receipts || [];
    db.receipts.push({id:uid(),store,date,total,discount,lines:named.map(r=>({...r,name:String(r.name).trim(),qty:Number(r.qty),price:Number(r.price),stock:!!r.stock}))});
    for (const line of db.receipts[db.receipts.length - 1].lines) {
      if (!line.stock) continue;
      const name = line.name;
      let product = db.products.find(p => norm(p.name) === norm(name));
      if (!product) {
        product = {id:uid(),name,cat:line.category || 'Alimentación',loc:(line.category || 'Alimentación') === 'Limpieza' ? 'Limpieza' : (line.category || 'Alimentación') === 'Higiene' ? 'Baño' : 'Despensa',unit:line.unit || 'unidades',min:0,target:0};
        db.products.push(product);
      }
      if (line.category) product.cat = line.category;
      const qty = Number(line.qty);
      db.lots.push({id:uid(),pid:product.id,qty,initial:qty,date,expiry:line.expiry || '',etype:line.etype || 'Caducidad',cost:Number(line.price),origin:'Compra'});
      db.moves.push({id:uid(),pid:product.id,date,qty,reason:'Entrada: Compra'});
      if (db.shopDone) delete db.shopDone[product.id];
      if (db.snooze) delete db.snooze[product.id];
    }
    if (save()) {
      message('Ticket guardado en el historial. Solo se han añadido al inventario las líneas que has marcado.');
      rows=[]; drawRows(); $('receiptImage').value=''; $('receiptRaw').textContent='';
      $('receiptStore').value=''; $('receiptDate').value=''; $('receiptTotal').value=''; $('receiptDiscount').value='0';
      renderReceipts();
    }
  }
  function renderReceipts() {
    const host = $('receiptHistory');
    if (!host || typeof db === 'undefined') return;
    const list = (db.receipts || []).slice().sort((a,b)=>b.date.localeCompare(a.date));
    host.innerHTML = list.map(x =>
      '<article><strong>' + safe(x.store || 'Tienda sin indicar') + '</strong><div>' +
      safe(x.date) + ' · ' + Number(x.total).toFixed(2) + ' €' +
      (x.discount ? ' · Descuento ' + Number(x.discount).toFixed(2) + ' €' : '') +
      '</div><small>' + x.lines.length + ' líneas: ' + x.lines.map(l=>safe(l.name)).join(', ') +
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
      window.render = function () { originalRender.apply(this, arguments); renderReceipts(); };
    }
  });
})();