// utils.js — helpers genéricos

export const VALUES5 = Array.from({length: 21}, (_,i) => i*5); // [0,5,10,...,100]

export function snap5(v){
  if (isNaN(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v/5)*5));
}

export function scoreSingle(secret, guess){
  const d = Math.abs(secret - guess);
  if (d === 0) return 3;
  if (d === 5) return 2;
  if (d === 10) return 1;
  return 0;
}

export function authorBonus(deltas){
  const best = Math.min(...deltas);
  if (best === 0) return 3;
  if (best === 5) return 2;
  return 0;
}

export function pad2(n){ return String(n).padStart(2,'0'); }

// IDs
export function rid(prefix="room"){
  return `${prefix}-${Math.random().toString(36).slice(2,7)}`;
}
export function uid(prefix="u"){
  return `${prefix}-${Math.random().toString(36).slice(2,9)}`;
}
