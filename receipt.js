// Módulo de tickets: OCR en el dispositivo y confirmación manual antes de guardar.
(function(){
  const $r = id => document.getElementById(id);
  let rows = [];
  let imageFile = null;
  const money = n => Number(n || 0).toFixed(2);
  function receiptMessage(t){ const el=$r('receiptMsg'); if(el) el.textContent=t; }
  function drawRows(){
    const host=$r('receiptRows'); if(!host)return;
    host.innerHTML=rows.map((r,i)=>'<article class="receipt-line"><div class="two"><div><label>Producto</label><input data-i="'+i+'" data-k="name" value="'+safe(r.name)+'"></div><div><label>Cantidad</label><input data-i="'+i+'" data-k="qty" type="number" min="0.001" step="any" value="'+safe(r.qty)+'"></div></div><div class="two"><div><label>Precio línea (€)</label><input data-i="'+i+'" data-k="price" type="number" min="0" step="0.01" value="'+safe(r.price)+'"></div><div><label>Unidad / formato (opcional)</label><input data-i="'+i+'" data-k="unit" value="'+safe(r.unit||'')+'"></div></div><label><input type="checkbox" data-i="'+i+'" data-k="stock" '+(r.stock?'checked':'')+' style="width:auto;min-height:auto"> Añadir al inventario al guardar</label><button type="button" class="alt" data-remove="'+i+'">Eliminar línea</button></article>').join('');
    host.querySelectorAll('[data-i]').forEach(el=>el.addEventListener('change',()=>{const i=+el.dataset.i,k=el.dataset.k;rows[i][k]=k==='stock'?el.checked:el.value;}));
    host.querySelectorAll('[data-remove]').forEach(el=>el.addEventListener('click',()=>{rows.splice(+el.dataset.remove,1);drawRows()}));
  }
  function safe(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function parseLines(text){
    const out=[];
    text.split(/\n+/).map(x=>x.trim()).filter(Boolean).forEach(line=>{
      if(/^(total|subtotal|iva|base imponible|descuento|ahorro|tarjeta|efectivo|cambio|gracias|lidl plus)/i.test(line))return;
      const m=line.match(/^(.*?)(?:\s{2,}|\s+)(\d+[,.]\d{2})\s*€?$/);
      if(m && m[1].length>1)out.push({name:m[1].replace(/\s+/g,' ').trim(),qty:1,price:m[2].replace(',','.'),unit:'',stock:false});
    });
    return out;
  }
  async function loadOCR(){
    if(window.Tesseract)return window.Tesseract;
    receiptMessage('Descargando el lector OCR y el idioma español…');
    await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';s.onload=resolve;s.onerror=()=>reject(Error('No se pudo descargar el lector OCR.'));document.head.appendChild(s)});
    return window.Tesseract;
  }
  async function scan(){
    const file=$r('receiptImage').files[0]; if(!file){receiptMessage('Selecciona o haz una foto del ticket.');return;}
    imageFile=file;
    try{
      const T=await loadOCR();
      receiptMessage('Leyendo el ticket… Puede tardar un poco la primera vez.');
      const result=await T.recognize(file,'spa',{logger:m=>{if(m.status==='recognizing text')receiptMessage('Reconociendo texto: '+Math.round((m.progress||0)*100)+'%')}});
      const text=result.data.text||'';
      const lines=text.split(/\n+/);
      const date=(text.match(/\b(\d{2})[/. -](\d{2})[/. -](\d{4})\b/)||[]);
      if(date[0])$r('receiptDate').value=date[3]+'-'+date[2]+'-'+date[1];
      const totalMatches=[...text.matchAll(/(?:TOTAL|IMPORTE TOTAL|TOTAL A PAGAR)[^\d]{0,15}(\d+[,.]\d{2})/gi)];
      if(totalMatches.length)$r('receiptTotal').value=totalMatches[totalMatches.length-1][1].replace(',','.');
      rows=parseLines(text);
      drawRows();
      $r('receiptRaw').textContent=text;
      receiptMessage(rows.length?'He detectado '+rows.length+' posibles líneas. Revisa y corrige antes de guardar.':'No he podido separar las líneas automáticamente. Puedes añadirlas manualmente.');
    }catch(e){receiptMessage(e.message||'Error al leer el ticket.');}
  }
  function addLine(){rows.push({name:'',qty:1,price:'0.00',unit:'',stock:false});drawRows();}
  function saveReceipt(){
    const store=$r('receiptStore').value.trim(),date=$r('receiptDate').value,total=+$r('receiptTotal').value,discount=+$r('receiptDiscount').value;
    if(!date||!Number.isFinite(total)||total<0){receiptMessage('Indica una fecha y un total válido.');return;}
    const valid=rows.filter(r=>r.name.trim()&&+r.qty>0&&+r.price>=0);
    if(!valid.length){receiptMessage('Añade al menos una línea con producto y precio.');return;}
    db.receipts ||= [];
    const receipt={id:uid(),store,date,total,discount,lines:valid.map(r=>({...r,qty:+r.qty,price:+r.price,stock:!!r.stock}))};
    db.receipts.push(receipt);
    for(const line of receipt.lines){
      if(!line.stock)continue;
      const name=line.name.trim();
      let p=db.products.find(x=>norm(x.name)===norm(name));
      if(!p){p={id:uid(),name,cat:'Alimentación',loc:'Despensa',unit:line.unit||'unidades',min:0,target:0};db.products.push(p);}
      const qty=+line.qty;
      const lot={id:uid(),pid:p.id,qty,initial:qty,date,expiry:'',etype:'Consumo preferente',cost:+line.price,origin:'Compra'};
      db.lots.push(lot);db.moves.push({id:uid(),pid:p.id,date,qty,reason:'Entrada: Compra'});delete db.shopDone[p.id];delete db.snooze[p.id];
    }
    if(save()){receiptMessage('Ticket guardado en el historial de gastos.');rows=[];drawRows();$r('receiptImage').value='';$r('receiptRaw').textContent='';}
  }
  function renderReceipts(){
    const host=$r('receiptHistory');if(!host)return;
    const list=(db.receipts||[]).slice().sort((a,b)=>b.date.localeCompare(a.date));
    host.innerHTML=list.map(x=>'<article><strong>'+safe(x.store||'Tienda sin indicar')+'</strong><div>'+safe(x.date)+' · '+money(x.total)+' €'+(x.discount?' · Descuento '+money(x.discount)+' €':'')+'</div><small>'+x.lines.length+' líneas: '+x.lines.map(l=>safe(l.name)).join(', ')+'</small></article>').join('')||'<p>Aún no hay tickets guardados.</p>';
  }
  window.addEventListener('load',()=>{
    const scanBtn=$r('scanReceipt');if(!scanBtn)return;
    scanBtn.addEventListener('click',scan);
    $r('addReceiptLine').addEventListener('click',addLine);
    $r('saveReceipt').addEventListener('click',saveReceipt);
    renderReceipts();
    const oldRender=window.render;
    if(typeof oldRender==='function')window.render=function(){oldRender();renderReceipts()};
  });
})();
