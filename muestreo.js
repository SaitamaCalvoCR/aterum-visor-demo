"use strict";

export function muestrear(grid, gt, vertices, step) {
  if (vertices.length < 2 || !Number.isFinite(step) || step <= 0) throw Error("Línea o intervalo inválido.");
  const segments = [];
  let total = 0;
  for (let i = 1; i < vertices.length; i++) {
    const [a, b] = vertices.slice(i-1,i+1);
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    if (length > 0) {
      segments.push({a,b,length,start:total});
      total += length;
    }
  }
  if (!Number.isFinite(total) || !total || total/step >= 100000) throw Error("Longitud fuera del rango de muestreo.");
  const distances = [];
  for (let i=0; i*step < total-1e-9; i++) distances.push(i*step);
  distances.push(total);
  let index = 0;
  const out = [];
  for (const distance of distances) {
    while (index+1 < segments.length && distance > segments[index].start+segments[index].length) index++;
    const {a,b,length,start} = segments[index];
    const t = (distance-start)/length;
    const x = a[0]+(b[0]-a[0])*t, y = a[1]+(b[1]-a[1])*t;
    const col = Math.floor((x-gt[0])/gt[1]), row = Math.floor((y-gt[3])/gt[5]);
    const outside = row < 0 || row >= grid.length || col < 0 || col >= grid[0].length;
    const z = outside ? null : grid[row][col];
    const before = out.at(-1);
    out.push({id:out.length+1,x,y,distancia_m:distance,elevacion_m:z,
      pendiente_pct:z !== null && before?.elevacion_m != null ? 100*(z-before.elevacion_m)/(distance-before.distancia_m) : null,
      estado:outside ? "fuera_extension" : z === null ? "sin_datos" : "valida"});
  }
  return out;
}

export function estadisticas(samples) {
  const z = samples.map(s=>s.elevacion_m);
  const valid = z.filter(v=>v !== null);
  let min=null,max=null,ascenso=null,descenso=null;
  for (const v of valid) {
    min=min===null?v:Math.min(min,v);
    max=max===null?v:Math.max(max,v);
  }
  for (let i=1;i<z.length;i++) if(z[i]!==null&&z[i-1]!==null) {
    const d=z[i]-z[i-1];
    ascenso=(ascenso??0)+Math.max(d,0);
    descenso=(descenso??0)+Math.max(-d,0);
  }
  return {longitud_m:samples.at(-1).distancia_m,inicial_m:z[0],final_m:z.at(-1),min_m:min,max_m:max,
    desnivel_m:z[0]!==null&&z.at(-1)!==null?z.at(-1)-z[0]:null,rango_m:min!==null?max-min:null,
    ascenso_m:ascenso,descenso_m:descenso,muestras_validas:valid.length,muestras_total:z.length};
}
