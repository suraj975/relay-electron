// Canvas equivalent of Relay for Mac's compact Paint.robot and dockTile.
// Use the original 250-unit robot coordinates inside each 72-point tile.
function paintRobot(canvas, row, time, over) {
  const ctx = canvas.getContext("2d");
  const scale = Math.max(2, window.devicePixelRatio);
  const pixels = Math.round(72 * scale);
  if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
  ctx.setTransform(pixels / 72, 0, 0, pixels / 72, 0, 0);
  ctx.clearRect(0, 0, 72, 72);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const ink = "#11172c",
    dark = "#0b1223";
  const shell =
    { "Claude Code": "#ff873a", Codex: "#e6e7f7", Terminal: "#808da9" }[
      row.provider
    ] || "#45aaff";
  const light =
    {
      "Needs you": "#ffbc49",
      Failed: "#ff687a",
      Running: "#5df1bd",
      Finished: "#c5acff",
      Idle: "#99bffc",
    }[row.status] || "#b1b7c6";
  const run = row.status === "Running",
    idle = row.status === "Idle",
    wait = row.status === "Needs you",
    failed = row.status === "Failed",
    done = row.status === "Finished";
  const hot = wait || failed;
  function box(x, y, w, h, r, color, edge = 0) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = color;
    ctx.fill();
    if (edge) {
      ctx.lineWidth = edge;
      ctx.strokeStyle = ink;
      ctx.stroke();
    }
  }
  function disk(x, y, r, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function line(x, y, u, v, color, width) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function glow(x, y, r) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, light + "aa");
    g.addColorStop(1, light + "00");
    disk(x, y, r, g);
  }
  const { sin, cos } = Math;
  const beat = sin(time * (run ? 7.5 : idle ? 1.75 : 3.5));
  const bounce = beat * (run ? 5 : idle ? 3 : 2);
  if (over || hot) {
    ctx.globalAlpha = over ? 0.18 : 0.094 + 0.019 * sin(time * 3.8);
    box(1, 1, 70, 70, 17, light);
    ctx.globalAlpha = 1;
  }
  disk(36, 28, 23.5, light + (hot || run ? "1c" : "0d"));
  ctx.lineWidth = hot ? 1.8 : 1;
  ctx.strokeStyle =
    light + (over ? "e5" : hot ? "dc" : run ? "57" : idle ? "29" : "8f");
  ctx.stroke();
  if (run || row.workingWhileWaiting) {
    const a = time * 1.6;
    ctx.beginPath();
    ctx.arc(36, 28, 23.5, a, a + 1.85);
    ctx.strokeStyle = "#5df1bd";
    ctx.lineWidth = 2;
    ctx.stroke();
    disk(36 + 23.5 * cos(a + 1.85), 28 + 23.5 * sin(a + 1.85), 1.75, "#c2ffea");
  }
  ctx.save();
  ctx.translate(35, 46.8);
  const zoom = 47 / (over ? 230 : 250);
  ctx.scale(zoom, zoom);
  box(-64, -17, 135, 29, 14, "#1e122a75");
  if (done) ctx.translate(0, -13 * Math.max(0, sin(time * 4)));
  for (const side of [-1, 1]) {
    const x = side * 21;
    line(side * 15, -57, x, -15, ink, 23);
    line(side * 15, -53, x, -15, "#45516c", 12);
    box(x - 16, -20, 38, 20, 9, shell, 4);
    box(x - 14, -10, 35, 8, 4, ink + "66");
  }
  ctx.translate(0, bounce);
  box(-38, -97, 78, 65, 20, shell, 5);
  box(-36, -63, 73, 29, 14, ink + "52");
  box(-11, -81, 42, 30, 9, ink);
  for (let i = 0; i < 3; i++) {
    const h = idle || failed ? 5 : 8 + 7 * Math.abs(sin(time * 4 + i));
    box(-4 + i * 10, -59 - h, 6, h, 3, light);
  }
  for (const side of [-1, 1]) {
    const [x, y, ex, ey] =
      wait && side < 0
        ? [-84 + sin(time * 8) * 15, -145 + cos(time * 8) * 10, -70, -89]
        : run
          ? [
              59 + side * 21,
              -65 + side * sin(time * 12) * 14,
              40 + side * 29,
              -83,
            ]
          : done
            ? [side * (88 + beat * 6), -126 + beat * 10, side * 70, -91]
            : idle
              ? [side * 14, -44 + beat * 2, side * 45, -52]
              : failed
                ? [side * 55, -27 + beat * 2, side * 48, -57]
                : [side * 50, -44 + beat * 3, side * 49, -56];
    line(side * 30, -82, ex, ey, ink, 23);
    line(side * 30, -82, ex, ey, shell, 14);
    line(ex, ey, x, y, ink, 21);
    line(ex, ey, x, y, "#657295", 12);
    box(x - 13, y - 12, 28, 27, 10, shell, 4);
    box(x - 8, y - 8, 16, 5, 2, "#ffffff73");
  }
  if (run) {
    box(11, -47, 99, 14, 6, "#344460", 4);
    for (let i = 0; i < 5; i++) box(18 + i * 18, -46, 11, 5, 2, light);
  }
  ctx.translate(
    sin(time * 1.6) * 4,
    -129 + bounce * 0.5 + (idle || failed ? 12 : 0),
  );
  ctx.rotate(
    failed
      ? -0.16 + 0.04 * beat
      : idle
        ? 0.17 + 0.05 * beat
        : wait
          ? -0.12 + 0.1 * beat
          : 0.055 * sin(time * 2) + (run ? 0.1 : 0),
  );
  line(-17, -36, -24, -62, ink, 5);
  disk(-24, -62, 7, light);
  glow(-24, -62, 23);
  box(-59, -46, 120, 91, 33, shell, 5);
  box(-56, 4, 110, 38, 19, ink + "3d");
  box(-41, -40, 77, 9, 4.5, "#ffffff7a");
  box(-66, -12, 21, 38, 10, shell, 4);
  box(-60, -5, 9, 22, 4, ink + "66");
  box(-34, -26, 94, 59, 21, "#091427", 4);
  box(-26, -21, 75, 8, 4, "#a5dbff26");
  for (const side of [-1, 1]) {
    const x = 14 + side * 19 + sin(time * 1.5) * 4;
    glow(x, 6, 21);
    if (idle || done) {
      const y = idle ? 5 : 7;
      line(x - 9, y, x, idle ? 9 : -1, light, 6);
      line(x, idle ? 9 : -1, x + 9, y, light, 6);
    } else if (failed) {
      line(x - 8, -3, x + 8, 13, light, 6);
      line(x + 8, -3, x - 8, 13, light, 6);
    } else {
      const blink = time % 3.7 > 3.52;
      box(
        x - (wait ? 8 : 6),
        blink ? 6 : -6,
        wait ? 16 : 12,
        blink ? 4 : 24,
        6,
        light,
      );
    }
  }
  if (idle) {
    ctx.translate(70, -68 - 7 * beat);
    ctx.rotate(-0.3);
    line(-12, -13, 12, -13, light, 6);
    line(12, -13, -12, 13, light, 6);
    line(-12, 13, 12, 13, light, 6);
  } else if (wait) {
    line(73, -31, 85, -41, light, 7);
    line(78, -9, 94, -10, light, 7);
  }
  ctx.restore();
  ctx.save();
  ctx.translate(54.8, row.question ? 12.25 : 43.75);
  if (hot) ctx.scale(19 / 16, 19 / 16);
  disk(0, 0, 9.5, dark);
  disk(0, 0, 8, light);
  if (run) {
    for (let i = -1; i <= 1; i++) {
      const h = (i ? 2.1 : 3.85) + sin(time * 8 + i * 2.2) * 1.1;
      line(i * 3.45, -h, i * 3.45, h, dark, 2);
    }
  } else if (idle) {
    disk(0, 0, 4.95, dark);
    disk(2.8, -2.7, 4.44, light);
  } else if (wait) {
    if (row.question) {
      ctx.strokeStyle = dark;
      ctx.lineWidth = 2.1;
      ctx.stroke(
        new Path2D("M-2.6 -2.9 C-2.3 -6.1 2.6 -6.1 2.6 -2.9 C2.6 -.6 0 -1 0 1"),
      );
    } else box(-1.28, -5, 2.56, 6.4, 1.25, dark);
    disk(0, 4, 1.35, dark);
  } else if (done) {
    line(-4, 0, -1, 3, dark, 2.25);
    line(-1, 3, 4.5, -3, dark, 2.25);
  } else if (failed) {
    line(-3, -3, 3, 3, dark, 2.35);
    line(-3, 3, 3, -3, dark, 2.35);
  } else line(-3, 0, 3, 0, dark, 2.3);
  ctx.restore();
}
