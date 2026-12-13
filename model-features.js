import {node, reducedMotion} from "./common.js";

export function modelExtras(root, toolbar, model, asset, pack) {
  const pins = [];
  const overlay = node("div",null,"model-hotspots");
  for (const item of Array.isArray(asset.puntos) ? asset.puntos : []) {
    if (!item?.titulo || !model.hasPoint(item.posicion)) continue;
    const pin = node("button","＋","model-pin");
    pin.setAttribute("aria-label",item.titulo);
    pin.onclick = () => {
      const panel = node("section",null,"model-note");
      panel.append(node("strong",item.titulo),node("p",item.descripcion));
      const close = node("button","Cerrar","button quiet");
      close.onclick = () => {panel.remove(); pin.focus();};
      panel.append(close);
      if (item.imagen) {
        try {
          const img=node("img"); img.src=pack.url(item.imagen); img.alt=item.titulo;
          panel.prepend(img);
        } catch { /* Optional image. */ }
      }
      root.querySelector(".model-note")?.remove();
      root.append(panel);
      close.focus();
    };
    overlay.append(pin);
    pins.push({pin,point:item.posicion});
  }
  if (pins.length) root.append(overlay);
  const poses = (Array.isArray(asset.recorrido) ? asset.recorrido : []).filter(item => item && model.pose(item,false));
  let timer, active = false, tourControl;
  function stop() {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    model.stop();
    tourControl.textContent = "Iniciar recorrido";
  }
  if (poses.length > 1 && !reducedMotion.matches) {
    tourControl = node("button","Iniciar recorrido","button quiet");
    tourControl.onclick = () => {
      if (active) {stop(); return;}
      active = true;
      tourControl.textContent = "Detener recorrido";
      let step = 0;
      const next = () => {
        if (!active) return;
        if (step >= poses.length) {stop(); return;}
        const pose = poses[step++];
        model.pose(pose);
        timer = setTimeout(next, Math.min(15000, Math.max(1000, pose.pausa_ms || 2200)));
      };
      next();
    };
    toolbar.append(tourControl);
  }
  return {stop, update() {
    for (const {pin,point} of pins) {
      const position = model.project(point);
      pin.hidden = !position;
      if (!position) continue;
      pin.style.left = `${position[0]}%`;
      pin.style.top = `${position[1]}%`;
    }
  }};
}
