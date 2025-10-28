// gauge.js — semicírculo SVG interactivo en pasos de 5
import { snap5, VALUES5 } from './utils.js';

export class Gauge {
  constructor(rootEl, { onChange, onConfirm } = {}){
    this.root = rootEl;
    this.onChange = onChange || (()=>{});
    this.onConfirm = onConfirm || (()=>{});
    this.width = 560;
    this.height = 280;
    this.cx = this.width/2;
    this.cy = this.height - 10;
    this.r  = Math.min(this.width, this.height) - 40;
    this.value = null; // selección local
    this.mode = 'guess'; // 'hint' | 'guess' | 'reveal'
    this.revealPins = []; // [{nick, value, color}] + secret {value, isSecret:true}

    this._build();
  }

  _build(){
    this.root.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'gauge';
    container.innerHTML = `
      <svg viewBox="0 0 ${this.width} ${this.height}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="gradArc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#7b8cff" />
            <stop offset="100%" stop-color="#32d6a7" />
          </linearGradient>
        </defs>
        <g id="arcGroup"></g>
        <g id="ticksGroup"></g>
        <g id="pinsGroup"></g>
      </svg>
      <div class="gauge-actions">
        <button id="btnClear" class="btn">Limpiar</button>
      </div>
    `;
    this.root.appendChild(container);
    this.svg = this.root.querySelector('svg');
    this.arcGroup = this.root.querySelector('#arcGroup');
    this.ticksGroup = this.root.querySelector('#ticksGroup');
    this.pinsGroup = this.root.querySelector('#pinsGroup');
    this.btnClear = this.root.querySelector('#btnClear');
    this.btnClear.addEventListener('click', ()=> this.setValue(null));

    this._drawArc();
    this._drawTicks();
    this._wirePointer();
  }

  _drawArc(){
    // Arco base
    const start = this._polar(-Math.PI);
    const end   = this._polar(0);
    const d = `M ${start.x} ${start.y} A ${this.r} ${this.r} 0 0 1 ${end.x} ${end.y}`;
    const path = this._el('path', { d, fill:'none', stroke:'url(#gradArc)', 'stroke-width': 10, 'stroke-linecap': 'round' });
    this.arcGroup.appendChild(path);
  }

  _drawTicks(){
    // 21 ticks en pasos de 5
    VALUES5.forEach((val, idx) => {
      const angle = this._angleForValue(val);
      const inner = this._polar(angle, this.r - 10);
      const outer = this._polar(angle, this.r + 6);
      const line = this._el('line', { x1:inner.x, y1:inner.y, x2:outer.x, y2:outer.y, stroke:'#3b4060', 'stroke-width': (val % 25 === 0) ? 3 : (val % 10 === 0) ? 2 : 1 });
      this.ticksGroup.appendChild(line);

      const hit = this._el('circle', { cx: inner.x, cy: inner.y, r: 16, fill: 'transparent', 'data-value': val });
      this.ticksGroup.appendChild(hit);

      if (val % 25 === 0){
        const lblPos = this._polar(angle, this.r - 36);
        const txt = this._el('text', { x: lblPos.x, y: lblPos.y, 'text-anchor':'middle', 'dominant-baseline':'central', fill:'#aab0d2', 'font-size': 12 });
        txt.textContent = String(val);
        this.ticksGroup.appendChild(txt);
      }
    });
  }

  _wirePointer(){
    this.ticksGroup.addEventListener('pointerdown', (e)=>{
      const target = e.target;
      const v = target.getAttribute && target.getAttribute('data-value');
      if (v != null){
        const snapped = snap5(parseInt(v,10));
        this.setValue(snapped);
        this.onChange?.(snapped);
      }
    });
  }

  setMode(mode){
    this.mode = mode;
    this._renderPins();
  }

  setValue(v){
    this.value = v;
    this._renderPins();
  }

  confirm(){
    if (this.value == null) return;
    this.onConfirm?.(this.value);
  }

  setRevealPins(pins){
    // pins: [{nick, value, color}] y uno con {isSecret:true, value}
    this.revealPins = pins || [];
    this._renderPins();
  }

  _renderPins(){
    this.pinsGroup.innerHTML = '';
    if (this.mode === 'guess'){
      if (this.value != null){
        const p = this._pinForValue(this.value, { color: '#b8c2ff' });
        this.pinsGroup.appendChild(p);
      }
    } else if (this.mode === 'reveal'){
      // agrupar por value para abanico
      const groups = new Map();
      this.revealPins.forEach(pin => {
        const key = pin.value;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(pin);
      });
      // render por grupo
      for (const [val, arr] of groups.entries()){
        const angle = this._angleForValue(val);
        const base = this._polar(angle);
        const tang = { x: -Math.sin(angle), y: Math.cos(angle) };
        const spread = 12;
        const mid = (arr.length - 1)/2;
        arr.forEach((pin, i) => {
          let x = base.x + (i - mid)*spread*tang.x;
          let y = base.y + (i - mid)*spread*tang.y;
          const elem = this._pin(x, y, pin);
          this.pinsGroup.appendChild(elem);
        });
      }
    }
  }

  _pinForValue(val, pinOpt={}){
    const angle = this._angleForValue(val);
    const pos = this._polar(angle);
    return this._pin(pos.x, pos.y, pinOpt);
  }

  _pin(x,y, { color = '#ffd66b', isSecret = false, nick } = {}){
    const g = this._el('g');
    const r = 7;
    const body = this._el('circle', { cx:x, cy:y, r, fill: isSecret ? '#ff6b6b' : color, stroke: '#0b0b12', 'stroke-width': 2 });
    g.appendChild(body);
    if (nick){
      const label = this._el('text', { x, y: y - 16, 'text-anchor':'middle', 'dominant-baseline':'central', fill:'#d7dcff', 'font-size': 11 });
      label.textContent = nick;
      g.appendChild(label);
    }
    if (isSecret){
      const star = this._el('text', { x, y: y + 20, 'text-anchor':'middle', 'dominant-baseline':'central', fill:'#ff9a9a', 'font-size': 11 });
      star.textContent = '★';
      g.appendChild(star);
    }
    return g;
  }

  _angleForValue(v){
    // map 0..100 -> -pi .. 0
    return Math.PI*(v/100) - Math.PI;
  }

  _polar(theta, rOpt){
    const r = (rOpt!=null ? rOpt : this.r);
    return { x: this.cx + r*Math.cos(theta), y: this.cy + r*Math.sin(theta) };
  }

  _el(tag, attrs={}){
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }
}
