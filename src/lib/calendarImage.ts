import type { Member, Ministry, Schedule } from "@/types";
import { getMinistryColor, getMinistryOrder } from "@/lib/helpers";

const WEEKDAYS = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
const WEEKDAY_FULL = ["DOMINGO", "SEGUNDA-FEIRA", "TERÇA-FEIRA", "QUARTA-FEIRA", "QUINTA-FEIRA", "SEXTA-FEIRA", "SÁBADO"];
const WEEKDAY_SHORT = ["DOMINGO", "SEGUNDA", "TERÇA", "QUARTA", "QUINTA", "SEXTA", "SÁBADO"];
const SHIFT_TIMES: Record<string, string> = { Manhã: "10H", Noite: "18H" };

type Entry = { ministry: string; colorIndex: number; shift: string; names: string[] };

/** Linhas de cada dia do mês, só com os ministérios escolhidos. */
export function buildCalendarDayEntries(
  schedules: Schedule[], ministries: Ministry[], members: Member[], ministryIds: string[], year: number, month: number,
) {
  const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const allowed = new Set(ministryIds);
  const result = new Map<string, Entry[]>();
  schedules
    .filter(s => s.date.startsWith(prefix) && allowed.has(s.ministryId))
    .forEach(s => {
      const min = ministries.find(m => m.id === s.ministryId);
      if (!min) return;
      const names = s.memberIds.map(id => members.find(m => m.id === id)?.name).filter(Boolean) as string[];
      const list = result.get(s.date) || [];
      list.push({ ministry: min.name, colorIndex: min.colorIndex, shift: s.shift, names });
      result.set(s.date, list);
    });
  result.forEach(list => list.sort((a, b) =>
    a.shift === b.shift ? getMinistryOrder(a.ministry) - getMinistryOrder(b.ministry) : a.shift === "Manhã" ? -1 : 1));
  return result;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  text.split(" ").forEach(word => {
    const c = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(c).width > max && cur) { out.push(cur); cur = word; } else cur = c;
  });
  if (cur) out.push(cur);
  return out;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawShiftIcon(ctx: CanvasRenderingContext2D, shift: string, x: number, y: number, s: number) {
  ctx.save();
  if (shift === "Manhã") {
    ctx.fillStyle = "#f4b400"; ctx.strokeStyle = "#f4b400"; ctx.lineWidth = Math.max(2, s / 9);
    ctx.beginPath(); ctx.arc(x, y, s * 0.3, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * s * 0.42, y + Math.sin(a) * s * 0.42);
      ctx.lineTo(x + Math.cos(a) * s * 0.58, y + Math.sin(a) * s * 0.58);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = "#3f51b5";
    ctx.beginPath(); ctx.arc(x, y, s * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath(); ctx.arc(x + s * 0.22, y - s * 0.14, s * 0.38, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function renderCalendarImage(opts: {
  schedules: Schedule[]; ministries: Ministry[]; members: Member[];
  ministryIds: string[]; year: number; month: number; monthLabel: string; title: string;
}): HTMLCanvasElement {
  const { year, month } = opts;
  const pre = `${year}-${String(month + 1).padStart(2, "0")}`;
  const entries = buildCalendarDayEntries(opts.schedules, opts.ministries, opts.members, opts.ministryIds, year, month);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = (size: number, weight = 600) => `${weight} ${size}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  const head = (size: number, weight = 800) => `${weight} ${size}px 'Outfit', 'Plus Jakarta Sans', sans-serif`;
  const color = (idx: number) => `hsl(${getMinistryColor(idx).replace(/ /g, ", ")})`;
  const dateOf = (d: number) => `${pre}-${String(d).padStart(2, "0")}`;

  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);

  // Só aparecem as colunas dos dias da semana que têm escala.
  let cols = [0, 1, 2, 3, 4, 5, 6].filter(c => cells.some((d, i) => i % 7 === c && d && entries.has(dateOf(d))));
  if (!cols.length) cols = [0, 1, 2, 3, 4, 5, 6];
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const w = cols.map(c => cells[i + c]);
    if (w.some(d => d)) weeks.push(w);
  }

  // Horários por dia da semana e ministério
  const times = new Map<number, Map<string, { colorIndex: number; shifts: Set<string> }>>();
  entries.forEach((list, date) => {
    const wd = new Date(date + "T12:00:00").getDay();
    const m = times.get(wd) || new Map();
    list.forEach(e => {
      const v = m.get(e.ministry) || { colorIndex: e.colorIndex, shifts: new Set<string>() };
      v.shifts.add(e.shift); m.set(e.ministry, v);
    });
    times.set(wd, m);
  });

  const W = 2560, headerH = 150, side = 80, leftW = 720, gap = 18;
  const gridX = side + leftW + 60, gridW = W - gridX - side;
  const colW = (gridW - gap * (cols.length - 1)) / cols.length;
  const gridTop = headerH + 110, weekH = 70;

  type Half = { shift: string; title: string; lines: { prefix?: string; text: string; color?: number }[] };
  const layout = (f: number) => {
    const lh = Math.round(f * 1.28);
    const halves = weeks.map(w => w.map((d, ci) => {
      if (!d) return [] as Half[];
      const list = entries.get(dateOf(d)) || [];
      const shifts = [...new Set(list.map(e => e.shift))];
      const hw = (shifts.length > 1 ? colW / 2 : colW) - 48;
      return shifts.map(sh => {
        const lines: Half["lines"] = [];
        list.filter(e => e.shift === sh).forEach(e => {
          ctx.font = font(f, 800);
          const prefix = `${e.ministry}: `;
          wrap(ctx, `${prefix}${e.names.length ? e.names.join(", ") : "—"}`, hw).forEach((t, k) =>
            lines.push(k === 0 ? { prefix, text: t.slice(prefix.length), color: e.colorIndex } : { text: t }));
        });
        return { shift: sh, title: `${WEEKDAY_SHORT[cols[ci]]} ${sh.toUpperCase()}`, lines };
      });
    }));
    const rowNeed = halves.map(r => Math.max(150, ...r.map(c => Math.max(0, ...c.map(h => h.lines.length)) * lh + f * 2.6 + 70)));
    return { halves, lh, rowNeed };
  };
  const targetH = 1440;
  const avail = targetH - gridTop - weekH - 50;
  let f = 26, lay = layout(f);
  while (f > 15 && lay.rowNeed.reduce((a, b) => a + b, 0) + gap * weeks.length > avail) { f -= 1; lay = layout(f); }
  const totalNeed = lay.rowNeed.reduce((a, b) => a + b, 0) + gap * weeks.length;
  const extra = Math.max(0, avail - totalNeed) / weeks.length;
  const rowHs = lay.rowNeed.map(h => h + extra);
  const H = Math.max(targetH, gridTop + weekH + totalNeed + 50);
  canvas.width = W; canvas.height = H;
  const { halves, lh } = lay;

  // Fundo e cabeçalho
  ctx.fillStyle = "#f3f1ec"; ctx.fillRect(0, 0, W, H);
  roundedRect(ctx, 0, -40, W, headerH + 40, 60); ctx.fillStyle = "#dcdbe2"; ctx.fill();
  ctx.fillStyle = "#3a3330"; ctx.textBaseline = "middle";
  ctx.textAlign = "left"; ctx.font = head(84, 700);
  ctx.fillText(opts.monthLabel.toUpperCase().replace(" DE ", " - "), side + 16, headerH / 2 + 4);
  ctx.textAlign = "right";
  ctx.fillText((opts.title || "Escala").toUpperCase(), W - side - 16, headerH / 2 + 4);

  // Painel de horários
  ctx.textAlign = "left";
  let y = gridTop + 40;
  ctx.font = head(52, 700); ctx.fillStyle = "#3a3330"; ctx.fillText("HORÁRIOS", side + 20, y + 20);
  const cx = side + 20 + ctx.measureText("HORÁRIOS").width + 90, cy = y + 20;
  ctx.beginPath(); ctx.arc(cx, cy, 52, 0, Math.PI * 2); ctx.fillStyle = "#2d6fe0"; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, 40, 0, Math.PI * 2); ctx.fillStyle = "#ffffff"; ctx.fill();
  ctx.strokeStyle = "#1f3f8a"; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - 26); ctx.moveTo(cx, cy); ctx.lineTo(cx + 18, cy); ctx.stroke();
  y += 150;
  const blocks = [...times.keys()].sort();
  const lines = blocks.reduce((n, wd) => n + 1 + times.get(wd)!.size, 0);
  const sf = Math.max(24, Math.min(44, Math.floor((H - y - 260) / (lines * 1.25 + blocks.length * 1.2))));
  blocks.forEach(wd => {
    ctx.font = head(sf, 800); ctx.fillStyle = "#3a3330";
    ctx.fillText(WEEKDAY_FULL[wd], side + 20, y); y += sf * 1.25;
    [...times.get(wd)!.entries()].sort((a, b) => getMinistryOrder(a[0]) - getMinistryOrder(b[0])).forEach(([name, v]) => {
      const label = `${name}: `;
      ctx.font = head(sf, 700); ctx.fillStyle = color(v.colorIndex);
      ctx.fillText(label, side + 20, y);
      const lw = ctx.measureText(label).width;
      ctx.fillStyle = "#3a3330";
      ctx.fillText([...v.shifts].sort(s => (s === "Manhã" ? -1 : 1)).map(s => SHIFT_TIMES[s] || s).join(" / "), side + 20 + lw, y);
      y += sf * 1.25;
    });
    y += sf * 1.2;
  });
  // Marca
  ctx.fillStyle = "#8b8790"; ctx.font = head(28, 600); ctx.fillText("IGREJA", side + 20, H - 150);
  ctx.fillStyle = "#6f6a72"; ctx.font = head(64, 800); ctx.fillText("NOVA ALIANÇA", side + 20, H - 100);
  ctx.textAlign = "right"; ctx.font = head(28, 600); ctx.fillText("João Pessoa | PB", side + 20 + ctx.measureText("x").width * 0 + 430, H - 50);

  // Cabeçalho dos dias
  roundedRect(ctx, gridX, gridTop, gridW, weekH - 12, 16); ctx.fillStyle = "#ddd3c4"; ctx.fill();
  ctx.textAlign = "center"; ctx.fillStyle = "#3a3330"; ctx.font = head(36, 600);
  cols.forEach((c, i) => ctx.fillText(WEEKDAYS[c], gridX + i * (colW + gap) + colW / 2, gridTop + (weekH - 12) / 2 + 2));

  const today = new Date();
  const todayDay = today.getFullYear() === year && today.getMonth() === month ? today.getDate() : null;
  let ry = gridTop + weekH + 4;
  weeks.forEach((w, ri) => {
    const rh = rowHs[ri];
    w.forEach((d, ci) => {
      if (!d) return;
      const x = gridX + ci * (colW + gap);
      const hs = halves[ri][ci];
      ctx.save();
      ctx.shadowColor = "rgba(60,40,20,0.10)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 4;
      roundedRect(ctx, x, ry, colW, rh, 18);
      ctx.fillStyle = hs.length ? "#ffffff" : "#ebe7df"; ctx.fill();
      ctx.restore();
      if (d === todayDay) { roundedRect(ctx, x, ry, colW, rh, 18); ctx.strokeStyle = "#3a3330"; ctx.lineWidth = 4; ctx.stroke(); }
      ctx.textAlign = "left"; ctx.font = head(38, 600); ctx.fillStyle = hs.length ? "#3a3330" : "#a49d92";
      ctx.fillText(String(d), x + 22, ry + 42);
      const hw = colW / Math.max(1, hs.length);
      hs.forEach((h, hi) => {
        const hx = x + hi * hw;
        if (hi > 0) { ctx.fillStyle = "#3a3330"; ctx.fillRect(hx, ry + 40, 3, rh - 80); }
        const titleF = Math.round(f * 1.05);
        const words = h.title.split(" ");
        ctx.font = head(titleF, 900); ctx.fillStyle = "#1c2a6b"; ctx.textAlign = "center";
        const tx = hx + hw / 2 + (hi === 0 ? 20 : 0);
        ctx.fillText(words[0], tx, ry + 38);
        ctx.fillText(words.slice(1).join(" "), tx, ry + 38 + titleF);
        const tw = Math.max(ctx.measureText(words[0]).width, ctx.measureText(words.slice(1).join(" ")).width);
        drawShiftIcon(ctx, h.shift, tx + tw / 2 + titleF, ry + 38, titleF * 1.1);
        ctx.textAlign = "left";
        const blockH = h.lines.length * lh;
        let ly = Math.max(ry + 38 + titleF * 2 + 10, ry + (rh + titleF * 2 + 20) / 2 - blockH / 2) + lh / 2;
        h.lines.forEach(l => {
          const lx = hx + 24;
          if (l.prefix) {
            ctx.font = font(f, 800); ctx.fillStyle = color(l.color!);
            ctx.fillText(l.prefix, lx, ly);
            const pw = ctx.measureText(l.prefix).width;
            ctx.font = font(f, 500); ctx.fillStyle = "#2e2a27"; ctx.fillText(l.text, lx + pw, ly);
          } else { ctx.font = font(f, 500); ctx.fillStyle = "#2e2a27"; ctx.fillText(l.text, lx + 12, ly); }
          ly += lh;
        });
      });
    });
    ry += rh + gap;
  });
  return canvas;
}
