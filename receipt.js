// Despensa Viva · lector semiautomático de tickets v2
// Reconstruye filas con la geometría del OCR; nunca añade productos sin confirmación.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  let rows = [];
  let lastUnmatched = [];

  function message(value) { const el = $('receiptMsg'); if (el) { el.textContent = value; el.setAttribute('aria-live','assertive'); } }
  function saveError(value, field) {
    message(value);
    // En iPhone el aviso emergente garantiza que el motivo no quede fuera de pantalla.
    if (typeof window.alert === 'function') window.alert(value);
    if (field) { try { field.focus(); } catch (_) {} }
  }
  function productKey(value) { return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' '); }
  function suggestedProduct(row) {
    db.receiptAliases = db.receiptAliases || {};
    const aliasId = db.receiptAliases[productKey(row.name)];
    if (aliasId && db.products.some(p => p.id === aliasId)) return aliasId;
    const exact = db.products.find(p => productKey(p.name) === productKey(row.name));
    return exact ? exact.id : '';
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
      '<div class="row"><strong class="grow">Línea ' + (i + 1) + '</strong>' +
      (r.confidence != null ? '<small class="' + (r.confidence < 65 ? 'warn' : 'muted') + '">Lectura OCR: ' + Math.round(r.confidence) + '%</small>' : '') + '</div>' +
      '<label>Producto detectado en el ticket</label><input data-i="' + i + '" data-k="name" value="' + safe(r.name) + '" autocomplete="off">' +
      '<label>Vincular con un producto de tu inventario</label><select data-i="' + i + '" data-k="productId"><option value="">Crear producto nuevo (sin vincular)</option>' +
      (db.products || []).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es',{sensitivity:'base'})).map(p=>'<option value="'+safe(p.id)+'"'+(r.productId===p.id?' selected':'')+'>'+safe(p.name)+' · '+safe(p.loc || '')+'</option>').join('') + '</select>' +
      '<small>Si eliges uno existente, la compra se añadirá a ese artículo y no creará un duplicado. La equivalencia se recordará para próximos tickets.</small>' +
      '<div class="two"><div><label>Precio línea (€)</label><input data-i="' + i + '" data-k="price" type="number" min="0" step="0.01" value="' + safe(r.price) + '"></div>' +
      '<div><label>Cantidad</label><input data-i="' + i + '" data-k="qty" type="number" min="0.001" step="any" value="' + safe(r.qty) + '"></div></div>' +
      '<label>Tipo de producto</label><select data-i="' + i + '" data-k="category">' +
      ['Alimentación','Limpieza','Higiene','Otros'].map(v => '<option' + ((r.category || 'Alimentación') === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
      '<label>Ubicación</label><select data-i="' + i + '" data-k="loc">' +
      ['Nevera','Despensa','Congelador','Baño','Limpieza','Otro'].map(v => '<option' + ((r.loc || 'Despensa') === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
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
      if (key === 'productId') {
        const p = db.products.find(x => x.id === el.value);
        if (p) { rows[i].category = p.cat || rows[i].category; rows[i].loc = p.loc || rows[i].loc || 'Despensa'; }
        drawRows();
      }
      if (key === 'category') {
        if (el.value !== 'Alimentación') { rows[i].expiry = ''; rows[i].etype = 'Caducidad'; }
        if (!rows[i].productId) rows[i].loc = el.value === 'Limpieza' ? 'Limpieza' : el.value === 'Higiene' ? 'Baño' : el.value === 'Alimentación' ? 'Despensa' : 'Otro';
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
    return /^(?:total|tota|subtotal|iva|base imponible|descuento|ahorro|tarjeta|efectivo|cambio|gracias|lidl\s*plus|promo|art[ií]culos?|unidades?|fecha|hora|cajero|ticket|factura|operaci[oó]n|www\.|https?:|calle\b|avda?\.?\b|avenida\b|plaza\b|c[oó]digo|tel[eé]fono\b|nif\b|cif\b|comercio\b|num\.?\s|m[eé]todo de pago|venta\b|recibo\b|atenci[oó]n|devoluci[oó]n|ahorro total|con\s+lidl|lidl\s*pay|caja\b|importe\b)\b/i.test(t) ||
      /\b(?:total\s+a\s+pagar|importe\s+total|lidl\s*plus|promo\s+lidl|recibo\s+para|ahorro\s+total|m[eé]todo\s+de\s+pago)\b/i.test(t) ||
      /^\d{4,6}\s+[a-záéíóúñ]/i.test(t) ||
      /^(?:[-—–|:;,.]+\s*)+$/.test(t);
  }
  function moneyAtEnd(s) {
    const m = String(s).match(/(?:^|\s)(\d{1,4})\s*[,.\/，]\s*(\d{2})(?:\s*€|\s*EUR)?\s*$/i);
    if (!m) return null;
    return {value:Number(m[1]+'.'+m[2]).toFixed(2),index:m.index+m[0].search(/\d/)};
  }
  function quantityFrom(s) {
    const m=String(s).match(/(?:^|\s)(\d+(?:[,.]\d+)?)\s*[xX×]\s*\d{1,3}[,.\/，]\s*\d{2}/);
    return m?Number(m[1].replace(',','.')):1;
  }
  function tidyName(s) {
    return normalizeLine(s).replace(/^[^A-Za-zÀ-ÿ0-9]+/,'').replace(/\s+(?:PVP|PRECIO)$/i,'').replace(/[\s:;,.€-]+$/g,'').replace(/\b(?:EUR|EURO)\b/gi,'').trim();
  }
  function buildOCRLines(data) {
    const raw=String(data&&data.text||'');
    const textLines=raw.split(/\r?\n/).map(text=>({text:normalizeLine(text),confidence:null,top:0,left:0})).filter(x=>x.text);
    if(textLines.length>1) return textLines;
    if(data&&Array.isArray(data.lines)&&data.lines.length>1) {
      return data.lines.map(line=>({text:normalizeLine(line.text),confidence:Number.isFinite(line.confidence)?line.confidence:null,top:line.bbox?.y0||0,left:line.bbox?.x0||0})).filter(x=>x.text);
    }
    if(data&&Array.isArray(data.words)&&data.words.length) {
      const groups=new Map();
      data.words.forEach(w=>{
        const key=[w.block_num,w.par_num,w.line_num].join('-');
        if(!groups.has(key)) groups.set(key,{words:[],top:w.bbox?w.bbox.y0:0,left:w.bbox?w.bbox.x0:0});
        groups.get(key).words.push(w);
      });
      const wordLines=Array.from(groups.values()).map(g=>({text:normalizeLine(g.words.sort((x,y)=>(x.bbox?.x0||0)-(y.bbox?.x0||0)).map(w=>w.text).join(' ')),confidence:g.words.reduce((sum,w)=>sum+(Number(w.confidence)||0),0)/g.words.length,top:g.top,left:g.left})).sort((x,y)=>x.top-y.top||x.left-y.left);
      if(wordLines.length) return wordLines.filter(x=>x.text);
    }
    return textLines;
  }
  function parseLines(data) {
    const all=buildOCRLines(data), found=[];
    const nif=all.findIndex(x=>/\b(?:NIF|CIF)\b/i.test(x.text));
    const start=nif>=0?nif+1:0;
    const stop=all.findIndex((x,i)=>i>=start && /^(?:TOTA(?:L)?\b|TOTAL\b|SUBTOTAL\b|IMPORTE\b|LIDL\s*PAY\b)/i.test(x.text));
    const end=stop>=0?stop:all.length;
    const candidates=nif>=0?all.slice(start,end):all;
    function add(name,price,qty,confidence) {
      const clean=tidyName(name);
      if(clean.length<3||!/[A-Za-zÀ-ÿ]{2}/.test(clean)||isNoise(clean)) return null;
      const row={name:clean,qty:qty||1,price:price||'',unit:'',category:'Alimentación',loc:'Despensa',expiry:'',etype:'Caducidad',stock:false,confidence};
      row.productId = suggestedProduct(row);
      found.push(row); return row;
    }
    let previous=null;
    for(const item of candidates) {
      const line=normalizeLine(item.text);
      if(!line||isNoise(line)||/\b(?:promo|lidl\s*plus|con\s+lidl)\b/i.test(line)) continue;
      const unit=line.match(/^(\d+(?:[,.]\d+)?)\s*[x×]\s*(\d{1,3}[,.]\d{2})\s*(?:EUR|€)?(?:\s|$)/i);
      if(unit) {
        const qty=Number(unit[1].replace(',','.')), unitPrice=Number(unit[2].replace(',','.'));
        if(previous&&!previous.price) {previous.qty=qty;previous.price=(qty*unitPrice).toFixed(2);}
        continue;
      }
      const amount=moneyAtEnd(line);
      if(amount) {
        const name=tidyName(line.slice(0,amount.index));
        if(name&&!isNoise(name)) previous=add(name,amount.value,quantityFrom(line),item.confidence)||previous;
        continue;
      }
      const clean=tidyName(line);
      if(clean&&!isNoise(clean)&&/[A-Za-zÀ-ÿ]{2}/.test(clean)) previous=add(clean,'',quantityFrom(line),item.confidence)||previous;
    }
    lastUnmatched=[];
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
  function addLine() { rows.push({name:'',productId:'',qty:1,price:'',unit:'',category:'Alimentación',loc:'Despensa',expiry:'',etype:'Caducidad',stock:false,confidence:null}); drawRows(); }

  function parseReceiptNumber(value) { const raw=String(value==null?'':value).trim().replace(/\s/g,'').replace(',','.'); return raw ? Number(raw) : NaN; }
  function saveReceipt() {
    const button = $('saveReceipt');
    try {
      // Recoger directamente los valores visibles antes de validar/guardar.
      const storeEl=$('receiptStore'), dateEl=$('receiptDate'), totalEl=$('receiptTotal'), discountEl=$('receiptDiscount');
      if (!storeEl || !dateEl || !totalEl || !discountEl) throw new Error('Faltan campos del ticket. Recarga la aplicación e inténtalo de nuevo.');
      const store=storeEl.value.trim(), date=dateEl.value;
      const total=Number(totalEl.value), discount=Number(discountEl.value || 0);
      if (!date || totalEl.value.trim()==='' || !Number.isFinite(total) || total<=0) {
        saveError('No se ha guardado: indica una fecha y un total válido mayor que cero.', totalEl); return;
      }
      // Asegurar que todas las ediciones visibles llegan al modelo, incluso en Safari.
      const host=$('receiptRows');
      if(host) host.querySelectorAll('[data-i]').forEach(el=>{
        const i=Number(el.dataset.i), key=el.dataset.k;
        if(rows[i]) rows[i][key]=key==='stock'?el.checked:el.value;
      });
      const named=rows.filter(x=>String(x.name||'').trim() && Number(x.qty)>0);
      const missingPrice=named.map((r,index)=>({r,index})).filter(x=>!Number.isFinite(parseReceiptNumber(x.r.price))||parseReceiptNumber(x.r.price)<0);
      if(missingPrice.length) {
        const bad=missingPrice[0];
        const field=host&&host.querySelector('[data-i="'+bad.index+'"][data-k="price"]');
        saveError('No se ha guardado. Revisa el precio de la línea '+(bad.index+1)+': '+String(bad.r.name).trim()+'. Acepto coma o punto, por ejemplo 3,50 o 3.50.', field); return;
      }
      const missingExpiry=named.map((r)=>({r,index:rows.indexOf(r)})).filter(x=>x.r.stock && (x.r.category||'Alimentación')==='Alimentación' && !x.r.expiry);
      if(missingExpiry.length) {
        const bad=missingExpiry[0];
        const field=host&&host.querySelector('[data-i="'+bad.index+'"][data-k="expiry"]');
        saveError('No se ha guardado. Falta la fecha de caducidad/consumo preferente de la línea '+(bad.index+1)+': '+String(bad.r.name).trim()+'. Añádela o desmarca «Añadir al inventario» si solo quieres guardar el gasto.', field); return;
      }
      if(!named.length) { saveError('No se ha guardado: añade al menos una línea con producto y precio.'); return; }
      db.receipts=db.receipts||[]; db.receiptAliases=db.receiptAliases||{};
      db.lots=db.lots||[]; db.moves=db.moves||[]; db.products=db.products||[];
      const receipt={id:uid(),store,date,total,discount,lines:named.map(x=>({...x,name:String(x.name).trim(),qty:Number(x.qty),price:parseReceiptNumber(x.price),stock:!!x.stock}))};
      db.receipts.push(receipt);
      for(const line of receipt.lines) {
        const selected=db.products.find(p=>p.id===line.productId);
        if(selected) db.receiptAliases[productKey(line.name)]=selected.id;
        if(!line.stock) continue;
        let product=selected||db.products.find(p=>productKey(p.name)===productKey(line.name));
        if(!product) {
          product={id:uid(),name:line.name,cat:line.category||'Alimentación',loc:line.loc||((line.category||'Alimentación')==='Limpieza'?'Limpieza':(line.category||'Alimentación')==='Higiene'?'Baño':(line.category||'Alimentación')==='Otros'?'Otro':'Despensa'),unit:line.unit||'unidades',min:0,target:0};
          db.products.push(product);
        } else {
          if(line.category) product.cat=line.category;
          if(line.loc) product.loc=line.loc;
        }
        const qty=Number(line.qty);
        db.lots.push({id:uid(),pid:product.id,qty,initial:qty,date,expiry:line.expiry||'',etype:line.etype||'Caducidad',cost:Number(line.price),origin:'Compra'});
        db.moves.push({id:uid(),pid:product.id,date,qty,reason:'Entrada: Compra'});
        if(db.shopDone) delete db.shopDone[product.id];
        if(db.snooze) delete db.snooze[product.id];
      }
      if(!save()) { saveError('No se pudo guardar en el dispositivo. Tus datos siguen en pantalla; no cierres la aplicación. Comprueba que hay espacio disponible y vuelve a intentarlo.'); return; }
      rows=[]; drawRows();
      if($('receiptImage')) $('receiptImage').value='';
      if($('receiptRaw')) $('receiptRaw').textContent='';
      storeEl.value=''; dateEl.value=''; totalEl.value=''; discountEl.value='0';
      renderReceipts();
      message('¡Todo guardado correctamente! El ticket está en el historial y las líneas marcadas se han añadido al inventario. Formulario reiniciado para el próximo ticket.');
    } catch(error) {
      console.error('Error guardando ticket:',error);
      saveError('ERROR al guardar el ticket: '+(error && error.message ? error.message : String(error || 'error inesperado'))+'. Tus datos siguen en pantalla; no cierres la aplicación.');
    } finally {
      if(button) button.disabled=false;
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
  function initReceiptUI() {
    if (!$('scanReceipt') || $('scanReceipt').dataset.receiptReady) return;
    $('scanReceipt').dataset.receiptReady='1';
    $('scanReceipt').addEventListener('click', scan);
    $('addReceiptLine').addEventListener('click', addLine);
    $('saveReceipt').addEventListener('click', function(event){ event.preventDefault(); saveReceipt(); });
    renderReceipts();
    if (typeof window.render === 'function' && !window.render.receiptWrapped) {
      const originalRender=window.render;
      const wrapped=function(){ originalRender.apply(this,arguments); renderReceipts(); };
      wrapped.receiptWrapped=true; window.render=wrapped;
    }
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',initReceiptUI,{once:true});
  else initReceiptUI();
})();