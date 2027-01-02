// 実装計画の「人間用」の図の、入力の確認と HTML の組み立て。撮影は render.ts。
// 見た目の値は rules/実装計画.md の「図の作り方」に合わせる。

export type Figure = { readonly file: string; readonly html: string };

const TEXT_LIMIT = { name: 16, place: 16, sentence: 24 } as const;
const COUNT_LIMIT = { items: 4, questions: 3, minOptions: 2, maxOptions: 3, checks: 4 } as const;
const MARKS = ["削除", "追加"] as const;

const WIDTH = "1600px";
const MARGIN = "64px";
const FONT = { heading: "56px", body: "32px", small: "28px" } as const;
const COLOR = {
  background: "#FBFBF8",
  text: "#14213D",
  emphasis: "#9A4A06",
  recommended: "#FDF1E2",
  removed: ["#FBE3E3", "#8A1C1C"],
  added: ["#E0F2E4", "#14532D"],
  card: "#FFFFFF",
  plain: "#F0F1EC",
  line: "#C9CAD3",
} as const;

const FONT_URL = "https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap";

const STYLE = `
* { box-sizing: border-box; margin: 0; padding: 0; min-width: 0; overflow-wrap: anywhere; }
body { width: ${WIDTH}; padding: ${MARGIN}; background: ${COLOR.background}; color: ${COLOR.text};
  font-family: "Noto Sans JP"; font-size: ${FONT.body}; line-height: 1.5; }
h1 { font-size: ${FONT.heading}; margin-bottom: 40px; }
h2 { font-size: ${FONT.body}; margin-bottom: 16px; }
h3 { font-size: ${FONT.body}; }
.columns { display: flex; align-items: stretch; gap: 32px; }
.column { flex: 1 1 0; background: ${COLOR.card}; border: 3px solid ${COLOR.text}; border-radius: 16px; padding: 32px; }
.arrow { align-self: center; font-size: ${FONT.heading}; font-weight: 700; color: ${COLOR.emphasis}; }
.item { display: flex; gap: 24px; background: ${COLOR.plain}; border-radius: 10px; padding: 16px 20px; margin-top: 16px; }
.item strong { flex: none; }
.item span { flex: 1 1 0; }
.removed { background: ${COLOR.removed[0]}; color: ${COLOR.removed[1]}; }
.added { background: ${COLOR.added[0]}; color: ${COLOR.added[1]}; }
.question + .question { margin-top: 48px; }
.options { display: flex; gap: 32px; }
.option { flex: 1 1 0; background: ${COLOR.card}; border: 3px solid ${COLOR.line}; border-radius: 16px; padding: 24px 32px; }
.recommended { background: ${COLOR.recommended}; border-color: ${COLOR.emphasis}; }
.badge { min-height: 42px; font-size: ${FONT.small}; font-weight: 700; color: ${COLOR.emphasis}; }
.option p { margin-top: 16px; }
.row { display: flex; align-items: center; gap: 40px; background: ${COLOR.card}; border: 3px solid ${COLOR.text}; border-radius: 16px; padding: 24px 32px; margin-top: 24px; }
.number { flex: none; font-size: ${FONT.heading}; font-weight: 700; color: ${COLOR.emphasis}; }
.row h3, .row p { flex: 1 1 0; }
`;

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const page = (heading: string, body: string) => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="${FONT_URL}">
<style>${STYLE}</style>
</head>
<body>
<h1>${heading}</h1>
${body}
</body>
</html>`;

type Fields = Record<string, unknown>;

function object(value: unknown, where: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(`${where}が足りないか、形が違います`);
  return value as Fields;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${where}の一覧が足りないか、形が違います`);
  return value;
}

/** 言葉があり、上限の字数以内であることを確かめて、HTML に載せる形にする。切り詰めない。 */
function word(value: unknown, limit: number, where: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${where}が足りません`);
  const length = [...value].length;
  if (length > limit) throw new Error(`${where}は${limit}字までです(${length}字): ${value}`);
  return escape(value);
}

function beforeAfter(input: unknown): string {
  const heading = "今 → 変更後";
  const sides = object(input, `${heading}: 中身`);
  let total = 0;
  const column = (value: unknown, label: string) => {
    const items = list(value, `${heading}: ${label}の項目`);
    if (items.length > COUNT_LIMIT.items)
      throw new Error(`${heading}: ${label}の項目は${COUNT_LIMIT.items}つまでです`);
    total += items.length;
    const rows = items.map((entry, index) => {
      const where = `${heading}: ${label}の${index + 1}番目の項目`;
      const { text, mark } = object(entry, where);
      const shown = word(text, TEXT_LIMIT.sentence, where);
      if (mark === undefined) return `<div class="item"><span>${shown}</span></div>`;
      if (!MARKS.includes(mark as (typeof MARKS)[number]))
        throw new Error(`${where}の印「${String(mark)}」は知りません(削除か追加)`);
      const kind = mark === "削除" ? "removed" : "added";
      return `<div class="item ${kind}"><strong>${mark}</strong><span>${shown}</span></div>`;
    });
    return `<div class="column"><h2>${label}</h2>${rows.join("")}</div>`;
  };
  const before = column(sides["before"], "今");
  const after = column(sides["after"], "変更後");
  if (total === 0) throw new Error(`${heading}: 項目が1つもありません`);
  return page(heading, `<div class="columns">${before}<div class="arrow">→</div>${after}</div>`);
}

function decide(input: unknown): string {
  const heading = "決めること";
  const questions = list(input, `${heading}: 問い`);
  if (questions.length === 0) throw new Error(`${heading}: 問いが足りません`);
  if (questions.length > COUNT_LIMIT.questions)
    throw new Error(`${heading}: 問いは${COUNT_LIMIT.questions}つまでです`);
  const sections = questions.map((entry, index) => {
    const where = `${heading}: ${index + 1}番目の問い`;
    const { question, options } = object(entry, where);
    const title = word(question, TEXT_LIMIT.sentence, where);
    const choices = list(options, `${where}の案`);
    if (choices.length < COUNT_LIMIT.minOptions || choices.length > COUNT_LIMIT.maxOptions)
      throw new Error(
        `${where}の案は${COUNT_LIMIT.minOptions}つか${COUNT_LIMIT.maxOptions}つにします`,
      );
    let recommendedCount = 0;
    const cards = choices.map((choice, at) => {
      const prefix = `${where}の、${at + 1}番目の`;
      const { name, description, recommended } = object(choice, `${prefix}案`);
      if (recommended !== undefined && typeof recommended !== "boolean")
        throw new Error(`${prefix}案のおすすめは true か false にします`);
      if (recommended) recommendedCount += 1;
      return `<div class="option${recommended ? " recommended" : ""}">
<div class="badge">${recommended ? "おすすめ" : ""}</div>
<h3>${word(name, TEXT_LIMIT.name, `${prefix}案の名前`)}</h3>
<p>${word(description, TEXT_LIMIT.sentence, `${prefix}案の説明`)}</p>
</div>`;
    });
    if (recommendedCount !== 1) throw new Error(`${where}のおすすめは1つだけにします`);
    return `<div class="question"><h2>${title}</h2><div class="options">${cards.join("")}</div></div>`;
  });
  return page(heading, sections.join(""));
}

function check(input: unknown): string {
  const heading = "あなたが確かめること";
  const rows = list(input, `${heading}: 中身`);
  if (rows.length === 0) throw new Error(`${heading}: 中身が足りません`);
  if (rows.length > COUNT_LIMIT.checks)
    throw new Error(`${heading}: ${COUNT_LIMIT.checks}つまでです`);
  const body = rows.map((entry, index) => {
    const prefix = `${heading}: ${index + 1}番目の`;
    const { place, what } = object(entry, `${prefix}内容`);
    return `<div class="row"><div class="number">${index + 1}</div>
<h3>${word(place, TEXT_LIMIT.place, `${prefix}見る場所`)}</h3>
<p>${word(what, TEXT_LIMIT.sentence, `${prefix}見ること`)}</p></div>`;
  });
  return page(heading, body.join(""));
}

/** 図の種類。並び順が、作る順になる。 */
const KINDS = {
  beforeAfter: { file: "02-before-after.png", build: beforeAfter },
  decide: { file: "03-decide.png", build: decide },
  check: { file: "04-check.png", build: check },
} as const;

/** 入力を確認して、入れた図だけの HTML を組み立てる。誤りがあれば、どこが誤りかを示して失敗する。 */
export function buildFigures(input: unknown): Figure[] {
  const fields = object(input, "図の入力");
  const unknown = Object.keys(fields).filter((key) => !Object.hasOwn(KINDS, key));
  if (unknown.length > 0) throw new Error(`知らない図の種類があります: ${unknown.join(", ")}`);
  const figures = Object.entries(KINDS)
    .filter(([key]) => Object.hasOwn(fields, key))
    .map(([key, { file, build }]) => ({ file, html: build(fields[key]) }));
  if (figures.length === 0) throw new Error("図が1つもありません");
  return figures;
}
