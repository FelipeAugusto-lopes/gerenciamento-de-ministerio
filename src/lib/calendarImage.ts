import type { Member, Ministry, Schedule } from "@/types";
import { getMinistryColor, getMinistryOrder } from "@/lib/helpers";

const WEEKDAYS = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];
const SHIFT_TIMES: Record<string, string> = { Manhã: "10:00", Noite: "18:00" };


/** Linhas de cada dia do mês, só com os ministérios escolhidos. */
export function buildCalendarDayEntries(
  schedules: Schedule[], ministries: Ministry[], members: Member[], ministryIds: string[], year: number, month: number,
) {
  const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const allowed = new Set(ministryIds);
  const result = new Map<string, { ministry: string; colorIndex: number; shift: string; names: string[] }[]>();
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
  const words = text.split(" ");
  const out: string[] = [];
  let cur = "";
  words.forEach(word => {
    const candidate = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(candidate).width > max && cur) {
      out.push(cur);
      cur = word;
    } else {
      cur = candidate;
    }
  });
  if (cur) out.push(cur);
  return out;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function renderCalendarImage(opts: {
  schedules: Schedule[]; ministries: Ministry[]; members: Member[];
  ministryIds: string[]; year: number; month: number; monthLabel: string; title: string;
}): HTMLCanvasElement {
  const { year, month } = opts;
  const entries = buildCalendarDayEntries(opts.schedules, opts.ministries, opts.members, opts.ministryIds, year, month);
  const W = 2600, margin = 40, pad = 24, headerH = 150, weekH = 56, legendH = 70;
  const targetH = Math.round(W / 1.4);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = (size: number, weight = 500) => `${weight} ${size}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  const color = (idx: number, a = 1) => `hsla(${getMinistryColor(idx).replace(/ /g, ", ")}, ${a})`;

  const first = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const rows = cells.length / 7;
  const gridW = W - margin * 2 - pad * 2;
  const busy = [0, 1, 2, 3, 4, 5, 6].map(c => cells.some((d, i) => i % 7 === c && d && entries.has(
    `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`)));
  // Dias com escala ganham colunas largas; dias vazios ficam estreitos.
  const weights = busy.map(b => (b ? 1 : 0.38));
  const totalW = weights.reduce((a, b) => a + b, 0);
  const colWs = weights.map(w => (gridW * w) / totalW);
  const colX = colWs.map((_, i) => colWs.slice(0, i).reduce((a, b) => a + b, 0));

  type L = { kind: "shift" | "min" | "name"; text: string; color?: number; prefix?: string };
  const layout = (f: number) => {
    const lh = Math.round(f * 1.3);
    const cellLines = cells.map((day, ci) => {
      const out: L[] = [];
      const textW = colWs[ci % 7] - 44;
      if (!day) return out;
      const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      let last = "";
      (entries.get(date) || []).forEach(e => {
        if (e.shift !== last) { out.push({ kind: "shift", text: `${e.shift === "Manhã" ? "☀" : "☾"} ${SHIFT_TIMES[e.shift] || e.shift}` }); last = e.shift; }
        ctx.font = font(f, 700);
        const prefix = `${e.ministry}:`;
        wrap(ctx, `${prefix} ${e.names.length ? e.names.join(", ") : "—"}`, textW - f).forEach((t, k) =>
          out.push(k === 0 ? { kind: "min", text: t.slice(prefix.length), prefix, color: e.colorIndex } : { kind: "name", text: t }));
      });
      return out;
    });
    const need = Math.max(...cellLines.map(l => l.length)) * lh + 70;
    return { cellLines, lh, rowH: Math.max(170, need) };
  };
  const fixedH = margin * 2 + headerH + weekH + legendH + pad;
  let f = 22, lay = layout(f);
  while (f > 15 && fixedH + rows * lay.rowH > targetH) { f -= 1; lay = layout(f); }
  const { cellLines, lh, rowH } = lay;
  const H = Math.max(targetH, fixedH + rows * rowH);
  canvas.width = W; canvas.height = H;

  ctx.fillStyle = "#f3efe7"; ctx.fillRect(0, 0, W, H);
  roundedRect(ctx, margin, margin, W - margin * 2, H - margin * 2, 32);
  ctx.fillStyle = "#ffffff"; ctx.fill();
  ctx.strokeStyle = "#e2dccf"; ctx.lineWidth = 2; ctx.stroke();

  // Cabeçalho
  const x0 = margin + pad;
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  ctx.fillStyle = "#7a3a24"; ctx.font = font(52, 800);
  ctx.fillText(opts.title || "Escala", x0 + 8, margin + 78);
  ctx.fillStyle = "#8a7f72"; ctx.font = font(30, 600);
  ctx.fillText(opts.monthLabel.toUpperCase(), x0 + 8, margin + 122);
  ctx.textAlign = "right"; ctx.font = font(26, 700); ctx.fillStyle = "#b9ab97";
  ctx.fillText("IGREJA NOVA ALIANÇA", W - margin - pad - 8, margin + 78);

  const weekY = margin + headerH;
  roundedRect(ctx, x0, weekY, gridW, weekH - 8, 14);
  ctx.fillStyle = "#3b2a20"; ctx.fill();
  ctx.textAlign = "center"; ctx.fillStyle = "#f3efe7"; ctx.font = font(22, 700);
  WEEKDAYS.forEach((w, i) => ctx.fillText(colWs[i] < 200 ? w.slice(0, 1) + w.slice(1).toLowerCase() : w, x0 + colX[i] + colWs[i] / 2, weekY + 32));
  ctx.textAlign = "left";

  const today = new Date();
  const todayDay = today.getFullYear() === year && today.getMonth() === month ? today.getDate() : null;
  const gridY = weekY + weekH;
  cells.forEach((day, i) => {
    const cx = x0 + colX[i % 7] + 5, cy = gridY + Math.floor(i / 7) * rowH + 5;
    const cw = colWs[i % 7] - 10, ch = rowH - 10;
    roundedRect(ctx, cx, cy, cw, ch, 16);
    if (!day) { ctx.fillStyle = "#faf8f4"; ctx.fill(); return; }
    const lines = cellLines[i];
    ctx.fillStyle = lines.length ? "#fffdf9" : "#fbfaf7"; ctx.fill();
    ctx.strokeStyle = day === todayDay ? "#7a3a24" : "#ebe5da"; ctx.lineWidth = day === todayDay ? 4 : 2; ctx.stroke();
    ctx.font = font(28, 800); ctx.fillStyle = i % 7 === 0 ? "#7a3a24" : "#3b2a20";
    ctx.fillText(String(day), cx + 16, cy + 38);
    let y = cy + 50 + lh;
    lines.forEach(l => {
      if (l.kind === "shift") {
        ctx.font = font(f, 700); ctx.fillStyle = l.text.startsWith("☀") ? "#b07d1f" : "#4d6390";
        ctx.fillText(l.text, cx + 16, y);
      } else if (l.kind === "min") {
        ctx.beginPath(); ctx.arc(cx + 16 + f * 0.3, y - f * 0.35, f * 0.3, 0, Math.PI * 2);
        ctx.fillStyle = color(l.color!); ctx.fill();
        ctx.font = font(f, 800); ctx.fillStyle = color(l.color!);
        ctx.fillText(l.prefix!, cx + 16 + f, y);
        const pw = ctx.measureText(l.prefix!).width;
        ctx.font = font(f, 500); ctx.fillStyle = "#3d3832";
        ctx.fillText(l.text, cx + 16 + f + pw, y);
      } else {
        ctx.font = font(f, 500); ctx.fillStyle = "#3d3832";
        ctx.fillText(l.text, cx + 16 + f, y);
      }
      y += lh;
    });
  });

  // Legenda
  const ly = H - margin - legendH / 2 - 4;
  let lx = x0 + 8;
  ctx.font = font(22, 600);
  opts.ministries.filter(m => opts.ministryIds.includes(m.id)).forEach(m => {
    const w = ctx.measureText(m.name).width + 50;
    if (lx + w > W - margin - pad) return;
    ctx.beginPath(); ctx.arc(lx + 10, ly - 8, 9, 0, Math.PI * 2); ctx.fillStyle = color(m.colorIndex); ctx.fill();
    ctx.fillStyle = "#5a524a"; ctx.fillText(m.name, lx + 26, ly);
    lx += w;
  });
  return canvas;
}
