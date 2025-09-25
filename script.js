// -----------------------
// CONFIG + DOM ELEMENTS
// -----------------------
const HOURS = 24;                 // poslednja 24h
const TICK_MS = 20000;            // refresh rate

// Single object holding sensor arrays
const device = {};

// Parameters & default thresholds
const params = [
  { key:'temper',  label:'Temperatura', unit:'°C',  min:18, max:30 },
  { key:'pressure', label:'Pritisak',    unit:'hPa', min:980, max:1030 },
  { key:'humi',   label:'Vlažnost',    unit:'%',   min:35, max:75 }
];

// -----------------------
// DOM ELEMENTS
// -----------------------
const els = {
  chartTemp: document.getElementById('chart-temper'),
  chartPress: document.getElementById('chart-pressure'),
  chartHum: document.getElementById('chart-humi'),
  overall: document.getElementById('overall'),
  alerts: document.getElementById('alerts'),
  kpi: document.getElementById('kpi'),
  saveBtn: document.getElementById('saveBtn'),
  defaultsBtn: document.getElementById('defaultsBtn'),
  resetBtn: document.getElementById('resetBtn'),
  inputs: {
    temper: { min: document.getElementById('min-temper'), max: document.getElementById('max-temper') },
    pressure:{ min: document.getElementById('min-pressure'), max: document.getElementById('max-pressure') },
    humi:  { min: document.getElementById('min-humi'), max: document.getElementById('max-humi') }
  }
};

// -----------------------
// THRESHOLDS HANDLING
// -----------------------
const TH_KEY = 'smartcampus.thresholds.v1';
let thresholds = {};

// Track which alerts are currently active so we don't repeat them
const activeAlerts = {}; // e.g. { temperLow: true, humiHigh: true }

// Load thresholds from localStorage or build defaults
function loadThresholds() {
  const saved = JSON.parse(localStorage.getItem(TH_KEY) || 'null');
  if (saved) return saved;

  const defaults = {};
  params.forEach(p => defaults[p.key] = { min: p.min, max: p.max });
  return defaults;
}

// Save thresholds to localStorage
function saveThresholds(obj) {
  localStorage.setItem(TH_KEY, JSON.stringify(obj));
}

// Fill input fields with threshold values
function fillInputs(thresholdsObj) {
  params.forEach(p => {
    els.inputs[p.key].min.value = thresholdsObj[p.key].min;
    els.inputs[p.key].max.value = thresholdsObj[p.key].max;
  });
}

// Read values from inputs into thresholds object
function readInputs() {
  params.forEach(p => {
    const min = parseFloat(els.inputs[p.key].min.value);
    const max = parseFloat(els.inputs[p.key].max.value);
    thresholds[p.key] = { min, max };
  });
}

// Reset thresholds to defaults from params
function setDefaults() {
  thresholds = {};
  params.forEach(p => thresholds[p.key] = { min: p.min, max: p.max });
  fillInputs(thresholds);
  saveThresholds(thresholds);
  redraw();
}

// -----------------------
// CANVAS CHART
// -----------------------
function drawChart(canvas, values, th, times){
  const ctx = canvas.getContext('2d');
  const W = canvas.width = canvas.clientWidth*2;
  const H = canvas.height = canvas.clientHeight*2;
  ctx.clearRect(0,0,W,H);

  const pad = 40;
  const plotW = W - pad - 10; const plotH = H - pad - 20;

  const minVal = Math.min(...values, th.min)-Math.abs(th.min)*0.05;
  const maxVal = Math.max(...values, th.max)+Math.abs(th.max)*0.05;
  const y = v => pad + plotH - (v - minVal) / (maxVal - minVal) * plotH;
  const x = i => pad + (i/(values.length-1))*plotW;

  // grid
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1; ctx.beginPath();
  for(let i=0;i<=6;i++){ const gy = pad + i*(plotH/6); ctx.moveTo(pad,gy); ctx.lineTo(W-10,gy); }
  ctx.stroke();

  // threshold zone
  ctx.fillStyle = 'rgba(112, 255, 195, 0.10)';
  const yMin = y(th.max), yMax = y(th.min);
  ctx.fillRect(pad, yMin, plotW, yMax-yMin);

  // threshold lines
  ctx.strokeStyle = 'rgba(255, 200, 0, .6)'; ctx.setLineDash([8,6]);
  ctx.beginPath(); ctx.moveTo(pad,y(th.min)); ctx.lineTo(W-10,y(th.min)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(pad,y(th.max)); ctx.lineTo(W-10,y(th.max)); ctx.stroke();
  ctx.setLineDash([]);

  // line
  ctx.lineWidth = 3; ctx.strokeStyle = '#50b4ff';
  ctx.beginPath(); values.forEach((v,i)=>{ const xx=x(i), yy=y(v); if(i===0) ctx.moveTo(xx,yy); else ctx.lineTo(xx,yy); });
  ctx.stroke();

  // points
  values.forEach((v,i)=>{
    const out = (v < th.min || v > th.max);
    ctx.fillStyle = out ? '#ff6b6b' : '#6ee7b7';
    ctx.beginPath(); ctx.arc(x(i), y(v), 5, 0, Math.PI*2); ctx.fill();
  });

  // axes labels
  ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(maxVal.toFixed(1), 4, y(maxVal));
  ctx.fillText(minVal.toFixed(1), 4, y(minVal));
  if (times && times.length > 1) {
    // times from Node-RED are usually Unix epoch ms or s
    const first = times[0] > 1e12 ? times[0] : times[0]*1000;
    //const last = times[times.length-1] > 1e12 ? times[times.length-1] : times[times.length-1]*1000;
    const tStart = new Date(first).toLocaleTimeString();
    //const tEnd = new Date(last).toLocaleTimeString();
    ctx.fillText(tStart, pad, H-8);
    ctx.fillText('sada', W-64, H-8);
  } else {
    ctx.fillText('start', pad, H-8);
    ctx.fillText('sada', W-64, H-8);
  }
}

// -----------------------
// KPI + STATUS
// -----------------------
function updateKPI(d){
  const nowIdx = d.temper.length-1;
  const items = [
    {k:'temper', label:'Temp', unit:'°C'},
    {k:'pressure',label:'Pritisak', unit:'hPa'},
    {k:'humi',  label:'Vlažnost', unit:'%'}
  ];
  els.kpi.innerHTML = items.map(it=>{
    const v = d[it.k][nowIdx]; const th = thresholds[it.k];
    const ok = (v>=th.min && v<=th.max);
    return `<div class="item"><div class="lbl">${it.label}</div><div class="val">${v} ${it.unit}</div><div class="${ok?'status ok':'status bad'}">${ok?'OK':'IZVAN GRANICA'}</div></div>`;
  }).join('');
}

function updateOverall(d){
  const idx = d.temper.length-1;
  const bad = params.some(p=> d[p.key][idx] < thresholds[p.key].min || d[p.key][idx] > thresholds[p.key].max );
  els.overall.className = 'status ' + (bad?'bad':'ok');
  els.overall.textContent = bad? '⚠️ UPOZORENJE: neki parametri su izvan granica' : '✅ Sistem u normali';
}

function pushAlert(key, text, severity='bad'){
  if(!activeAlerts[key]) {    // show only if not already active
    activeAlerts[key] = true;
    const div = document.createElement('div');
    div.className = 'pill ' + (severity==='warn'?'warn':'bad');
    div.dataset.alertKey = key;    // mark with key for later removal
    div.textContent = new Date().toLocaleTimeString() + ' — ' + text;
    els.alerts.prepend(div);
  } 
}

function clearAlert(key) {
  if(activeAlerts[key]) {
    activeAlerts[key] = false;
    const el = els.alerts.querySelector(`[data-alert-key="${key}"]`);
    if(el)
      el.remove();
  }
}

function redraw(){
  if(!device.temper) return; // skip if no data yet
  drawChart(els.chartTemp,  device.temper,  thresholds.temper, device.time);
  drawChart(els.chartPress, device.pressure, thresholds.pressure, device.time);
  drawChart(els.chartHum,   device.humi,   thresholds.humi, device.time);
  updateKPI(device);
  updateOverall(device);
}

// -----------------------
// FETCH SENSOR DATA
// -----------------------
async function fetchSensorData() {
  try {
    const res  = await fetch('http://127.0.0.1:1880/api/devices');
    const json = await res.json();

    Object.assign(device, json);

    const cutoff = Date.now() - 24*60*60*1000; // 24 hours ago
    while (device.time.length && (device.time[0] > 1e12 ? device.time[0] : device.time[0]*1000) < cutoff) {
      device.time.shift();
      device.temper.shift();
      device.pressure.shift();
      device.humi.shift();
    }

    const idx = device.temper.length-1;

    // temperatura
    (device.temper[idx]  < thresholds.temper.min)
      ? pushAlert('temperLow', 'Temperatura je preniska')
      : clearAlert('temperLow');
    
    (device.temper[idx]  > thresholds.temper.max)   
      ? pushAlert('temperHigh', 'Temperatura je previsoka')
      : clearAlert('temperHigh');

    // vlaznost
    (device.humi[idx]    < thresholds.humi.min)     
      ? pushAlert('humiLow', 'Vlažnost je preniska')
      : clearAlert('humiLow');

    (device.humi[idx]    > thresholds.humi.max)     
    ? pushAlert('humiHigh', 'Vlažnost je previsoka')
    : clearAlert('humiHigh');

    // pritisak
    (device.pressure[idx]< thresholds.pressure.min) 
    ? pushAlert('pressureLow', 'Pritisak je nizak','warn')
    : clearAlert('pressureLow');

    (device.pressure[idx]> thresholds.pressure.max) 
    ? pushAlert('pressureHigh', 'Pritisak je visok','warn')
    : clearAlert('pressureHigh');

    redraw();
  } catch(err) {
    console.error('Fetch error:', err);
  }
}

// -----------------------
// INIT
// -----------------------
document.addEventListener('DOMContentLoaded', async ()=>{
  // Load thresholds (localStorage or defaults)
  thresholds = loadThresholds();
  fillInputs(thresholds);

  // Attach buttons
  els.saveBtn.addEventListener('click', ()=>{
    readInputs();
    saveThresholds(thresholds);
    redraw();
  });
  els.defaultsBtn.addEventListener('click', setDefaults);
  els.resetBtn.addEventListener('click', fetchSensorData);

  // Initial data fetch
  await fetchSensorData();

  // Refresh at interval
  setInterval(fetchSensorData, TICK_MS);
});
