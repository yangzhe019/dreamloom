import { markdownDom } from "./markdownContent";

export const storyboardTemplate = [
  "## 场1", "### 片段1（约10秒）", "",
  "| 序号 | 画面描述 | 时长 | 景别 | 运镜 | 台词 | 音效 |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  "| 1 |  | 5秒 |  |  |  |  |",
  "| 2 |  | 5秒 |  |  |  |  |", "",
].join("\n");

function timecode(ms: number) {
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return pad(ms / 3600000) + ":" + pad(ms / 60000 % 60) + ":" + pad(ms / 1000 % 60) + "," + String(ms % 1000).padStart(3, "0");
}

function durationMs(text: string) {
  const match = /^(\d+(?:\.\d{1,3})?)\s*(?:s|秒)?$/i.exec(text.trim());
  const ms = match ? Math.round(Number(match[1]) * 1000) : 0;
  return Number.isSafeInteger(ms) ? ms : 0;
}

function estimateSpeechMs(lines: readonly string[]) {
  const speech = lines.map(line => line.replace(/^[^：:]{1,12}[：:]/, "").trim()).filter(Boolean);
  if (!speech.length) return 0;
  let ms = 0;
  for (const line of speech) {
    const hanAndDigits = line.match(/[\p{Script=Han}\d]/gu)?.length ?? 0;
    const words = line.match(/[a-z]+/gi)?.length ?? 0;
    const minorPauses = line.match(/[，,、；;]/g)?.length ?? 0;
    const majorPauses = line.match(/[。！？!?…]+/g)?.length ?? 0;
    ms += hanAndDigits * 240 + words * 350 + minorPauses * 220 + majorPauses * 380;
  }
  ms += Math.max(0, speech.length - 1) * 350;
  return ms;
}

// 参考实战分镜节奏：15秒段预留4秒表演动作，10秒段预留3秒，短镜预留约25%（至少1秒）。
function dialogueBudgetMs(shotMs: number) {
  if (shotMs >= 15000) return Math.max(1000, shotMs - 4000);
  if (shotMs >= 10000) return Math.max(1000, shotMs - 3000);
  return Math.max(800, shotMs - Math.max(1000, Math.round(shotMs * 0.25)));
}

// 分集流程的七列表。复用编辑器的解析结果，兼容 Markdown 与富文本保存的 HTML 表格。
export function reviewStoryboard(text: string) {
  const doc = markdownDom(text);
  for (const br of doc.querySelectorAll("br")) br.replaceWith("\n");
  const errors: string[] = [], warnings: string[] = [], cues: string[] = [];
  let total = 0, shots = 0, sections = 0, lastNumber = 0;
  let segment = "", declared = 0, scene = "";
  let previousSegment = 0;
  const checkPendingSegment = () => {
    if (segment) errors.push([scene, segment].filter(Boolean).join(" · ") + " 未找到分镜表，请检查表头和格式");
  };
  const cellText = (cell?: Element) => (cell?.textContent || "").trim();
  for (const item of doc.querySelectorAll("h1,h2,h3,h4,h5,h6,table")) {
    if (!(item instanceof HTMLTableElement)) {
      const title = cellText(item);
      if (/^场\s*\d/.test(title)) {
        checkPendingSegment();
        scene = title.split(/[：:｜|]/)[0].trim();
        segment = "";
        previousSegment = 0;
        declared = 0;
      }
      const section = title.match(/^片段\s*(\d+)/);
      if (section) {
        checkPendingSegment();
        segment = title.split(/[(（]/)[0].trim();
        const number = Number(section[1]);
        const where = [scene, segment].filter(Boolean).join(" · ");
        if (previousSegment && number !== previousSegment + 1) errors.push(where + " 片段号不连续，上一段为 " + previousSegment);
        previousSegment = number;
        declared = durationMs(title.match(/[（(]\s*约?\s*([\d.]+\s*(?:秒|s))\s*[）)]/i)?.[1] || "");
        if (!declared) warnings.push(where + " 未识别预计时长，请按“片段1（约10秒）”填写");
      }
      continue;
    }
    const [head, ...rows] = Array.from(item.rows);
    if (!head) continue;
    const columns = Array.from(head.cells, cellText);
    if (!columns.includes("画面描述") && !(columns.includes("台词") && columns.includes("序号"))) continue;
    sections++;
    const where = [scene, segment || "表" + sections].filter(Boolean).join(" · ");
    const expected = ["序号", "画面描述", "时长", "景别", "运镜", "台词", "音效"];
    const missing = expected.filter(col => columns.filter(name => name === col).length !== 1);
    if (missing.length) errors.push(where + " 缺少或重复列：" + missing.join("、"));
    if (!rows.length) errors.push(where + " 没有镜头");
    const start = total;
    let complete = true;
    for (const [i, row] of rows.entries()) {
      shots++;
      const read = (key: string) => cellText(row.cells[columns.indexOf(key)]);
      const number = Number(read("序号"));
      const validNumber = /^\d+$/.test(read("序号")) && Number.isSafeInteger(number) && number > 0;
      const label = where + (validNumber ? " · 镜" + number : " · 第" + (i + 1) + "行");
      if (!validNumber) errors.push(label + " 请填写正整数镜号");
      else {
        if (lastNumber && lastNumber + 1 !== number) errors.push(label + " 镜号不连续，上一镜为 " + lastNumber);
        lastNumber = number;
      }
      if (!read("画面描述")) errors.push(label + " 缺少画面描述");
      const ms = durationMs(read("时长"));
      if (!ms || !Number.isSafeInteger(total + ms)) {
        errors.push(label + " 请填写正秒数，如 3.5 秒");
        complete = false;
        continue;
      }
      const dialogue = read("台词");
      if (dialogue && !/^(?:无|无台词|无对白|静默|[—–\-…/]+)$/.test(dialogue)) {
        const lines = dialogue.split(/\n+/).map(line => line.trim()).filter(Boolean);
        const speechMs = estimateSpeechMs(lines);
        const budgetMs = dialogueBudgetMs(ms);
        if (speechMs > budgetMs) {
          warnings.push(label + ` 台词估读约 ${(speechMs / 1000).toFixed(1)} 秒，超出预留表演后的对白预算 ${(budgetMs / 1000).toFixed(1)} 秒，建议删字或拆镜`);
        }
        cues.push([cues.length + 1, timecode(total) + " --> " + timecode(total + ms), ...lines].join("\r\n"));
      }
      total += ms;
    }
    const length = total - start;
    if (complete && declared && declared !== length) errors.push(where + " 标注 " + declared / 1000 + " 秒，逐镜合计 " + length / 1000 + " 秒");
    if (length > 15000) warnings.push(where + " 超出分集流程的 15 秒规划上限，建议分段");
    segment = "";
    declared = 0;
  }
  checkPendingSegment();
  return { errors, warnings, shots, sections, seconds: total / 1000, subtitles: errors.length ? "" : cues.join("\r\n\r\n") };
}
