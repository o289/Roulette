// @vitest-environment jsdom
// HTMLの組み立てと入力の確認だけを見る。ブラウザは起動しない(jsdom でスタイルを読む)。
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "vite-plus/test";
import { buildFigures } from "../../scripts/plan-figures/figures.ts";
import { run } from "../../scripts/plan-figures/render.ts";

const BEFORE_AFTER = "02-before-after.png";
const DECIDE = "03-decide.png";
const CHECK = "04-check.png";

type Item = { text: string; mark?: string };
type Option = { name: string; description: string; recommended?: boolean };
type Question = { question: string; options: Option[] };
type Row = { place: string; what: string };
type Input = {
  beforeAfter: { before: Item[]; after: Item[] };
  decide: Question[];
  check: Row[];
};

/** 3種類の図がすべてそろった、正しい入力。呼ぶたびに新しく作る。 */
const validInput = (): Input => ({
  beforeAfter: {
    before: [{ text: "手で図を描く" }, { text: "色がばらばら", mark: "削除" }],
    after: [{ text: "言葉を入れる" }, { text: "色がそろう", mark: "追加" }],
  },
  decide: [
    {
      question: "書体の読み込み",
      options: [
        { name: "配信から読む", description: "依存を足さない", recommended: true },
        { name: "依存を足す", description: "通信がいらない" },
      ],
    },
    {
      question: "文字の上限",
      options: [
        { name: "短くする", description: "図がすっきりする" },
        { name: "長くする", description: "言葉を入れやすい", recommended: true },
        { name: "決めない", description: "自由に書ける" },
      ],
    },
  ],
  check: [
    { place: "図の見出し", what: "大きく読める" },
    { place: "図の右端", what: "文字が切れない" },
  ],
});

/** 図の HTML を画面に読み込み、スタイルまで調べられるようにする。 */
function load(html: string): Document {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  document.replaceChild(
    document.importNode(parsed.documentElement, true),
    document.documentElement,
  );
  return document;
}

function figure(input: unknown, file: string): Document {
  const found = buildFigures(input).find((entry) => entry.file === file);
  assert.ok(found, `${file} がない`);
  return load(found.html);
}

const elements = (page: Document) =>
  [...page.body.querySelectorAll<HTMLElement>("*")].filter((node) => node.tagName !== "STYLE");

/** 画面に出る文字を、上(左)から順に並べたもの。スタイルは含めない。 */
function visibleText(node: Element): string {
  const copy = node.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll("style, script")) hidden.remove();
  return copy.textContent!.replace(/\s+/g, " ").trim();
}

/** その言葉を直接持つ要素。 */
function elementOf(page: Document, text: string): HTMLElement {
  const found = elements(page).filter((node) => node.textContent!.includes(text));
  const innermost = found.find(
    (node) => !found.some((other) => other !== node && node.contains(other)),
  );
  assert.ok(innermost, `「${text}」が図にない`);
  return innermost;
}

/** 言葉を囲む枠のうち、ほかの言葉(others)を含まない一番外側の要素。 */
function boxOf(page: Document, text: string, others: readonly string[]): HTMLElement {
  let box = elementOf(page, text);
  while (
    box.parentElement &&
    box.parentElement !== page.body &&
    !others.some((other) => box.parentElement!.textContent!.includes(other))
  )
    box = box.parentElement;
  return box;
}

const background = (node: Element) => getComputedStyle(node).backgroundColor;
const color = (node: Element) => getComputedStyle(node).color;
const within = (box: HTMLElement) => [box, ...box.querySelectorAll<HTMLElement>("*")];

const REMOVED = { background: "rgb(251, 227, 227)", color: "rgb(138, 28, 28)" };
const ADDED = { background: "rgb(224, 242, 228)", color: "rgb(20, 83, 45)" };
const RECOMMENDED_BACKGROUND = "rgb(253, 241, 226)";
const EMPHASIS = "rgb(154, 74, 6)";

function assertInOrder(text: string, words: readonly string[]) {
  let from = 0;
  for (const word of words) {
    const at = text.indexOf(word, from);
    assert.ok(at >= 0, `「${word}」が順に載っていない: ${text}`);
    from = at + word.length;
  }
}

/** 入力が理由つきで失敗することを確かめる。理由には parts の言葉がすべて含まれる。 */
function assertRejected(input: unknown, parts: readonly string[]) {
  assert.throws(
    () => buildFigures(input),
    (error: Error) => {
      for (const part of parts)
        assert.ok(error.message.includes(part), `理由に「${part}」がない: ${error.message}`);
      return true;
    },
  );
}

const changed = (edit: (input: Input) => void): Input => {
  const input = validInput();
  edit(input);
  return input;
};

test("「今 → 変更後」は、左に今、右に変更後として、入れた言葉が順に載る", () => {
  const page = figure(validInput(), BEFORE_AFTER);
  assert.equal(visibleText(page.querySelector("h1")!), "今 → 変更後");
  page.querySelector("h1")!.remove();
  // 横並びは文書の順に左から置くので、順番で左右を確かめる。
  assertInOrder(visibleText(page.body), [
    "今",
    "手で図を描く",
    "色がばらばら",
    "変更後",
    "言葉を入れる",
    "色がそろう",
  ]);
  for (const text of ["手で図を描く", "言葉を入れる"])
    assert.equal(getComputedStyle(elementOf(page, text)).fontSize, "32px", text);
});

test("「削除」「追加」の印を付けた項目は、指定の色と「削除」「追加」の言葉が付く", () => {
  const page = figure(validInput(), BEFORE_AFTER);
  const texts = ["手で図を描く", "色がばらばら", "言葉を入れる", "色がそろう"];
  const box = (text: string) =>
    boxOf(
      page,
      text,
      texts.filter((other) => other !== text),
    );
  for (const [text, word, expected] of [
    ["色がばらばら", "削除", REMOVED],
    ["色がそろう", "追加", ADDED],
  ] as const) {
    const marked = within(box(text)).find((node) => background(node) === expected.background);
    assert.ok(marked, `「${text}」に${word}の背景がない`);
    assert.equal(color(marked), expected.color);
    assert.ok(marked.textContent!.includes(text));
    assert.ok(marked.textContent!.includes(word));
  }
  for (const text of ["手で図を描く", "言葉を入れる"]) {
    const plain = box(text);
    assert.doesNotMatch(visibleText(plain), /削除|追加/);
    for (const node of within(plain))
      assert.ok(![REMOVED.background, ADDED.background].includes(background(node)));
  }
});

test("「決めること」は、問いごとに案が並び、おすすめの案だけに「おすすめ」の言葉と色が付く", () => {
  const input = validInput();
  const page = figure(input, DECIDE);
  assert.equal(visibleText(page.querySelector("h1")!), "決めること");
  assertInOrder(
    visibleText(page.body),
    input.decide.map(({ question }) => question),
  );
  // 問いの後に、その問いの案が、次の問いより前に載る。
  const text = visibleText(page.body);
  input.decide.forEach(({ question, options }, index) => {
    const next = input.decide[index + 1];
    const end = next ? text.indexOf(next.question) : text.length;
    const section = text.slice(text.indexOf(question), end);
    for (const { name, description } of options) {
      assert.ok(section.includes(name), `「${question}」に「${name}」がない`);
      assert.ok(section.includes(description), `「${question}」に「${description}」がない`);
    }
  });
  // 案は、入れた順に並ぶ。
  assertInOrder(
    text,
    input.decide.flatMap((entry) => entry.options.map(({ name }) => name)),
  );
  const options = input.decide.flatMap((entry) => entry.options);
  for (const { name } of options)
    assert.equal(getComputedStyle(elementOf(page, name)).fontSize, "32px", name);
  for (const { name, description, recommended } of options) {
    const card = boxOf(
      page,
      name,
      options.filter((other) => other.name !== name).map((other) => other.name),
    );
    assert.ok(card.textContent!.includes(description));
    const colored = within(card).filter((node) => background(node) === RECOMMENDED_BACKGROUND);
    if (recommended) {
      assert.ok(
        colored.some((node) => node.textContent!.includes(name)),
        `「${name}」におすすめの色がない`,
      );
      const label = within(card).find((node) => visibleText(node) === "おすすめ");
      assert.ok(label, `「${name}」に「おすすめ」の言葉がない`);
      assert.equal(color(label), EMPHASIS);
    } else {
      assert.equal(colored.length, 0, `「${name}」におすすめの色が付いている`);
      assert.ok(!card.textContent!.includes("おすすめ"));
    }
  }
});

test("「あなたが確かめること」は、見る場所と見ることが、入れた順に番号付きで並ぶ", () => {
  const input = validInput();
  const page = figure(input, CHECK);
  assert.equal(visibleText(page.querySelector("h1")!), "あなたが確かめること");
  page.querySelector("h1")!.remove();
  assertInOrder(
    visibleText(page.body),
    input.check.flatMap(({ place, what }, index) => [String(index + 1), place, what]),
  );
});

test("どの図も、横幅1600px、余白64px、指定の背景と文字の色で、文字は見出し56px、本文32px、最小28pxになる", () => {
  const figures = buildFigures(validInput());
  assert.equal(figures.length, 3);
  for (const { file, html } of figures) {
    const page = load(html);
    const body = getComputedStyle(page.body);
    assert.equal(body.width, "1600px", file);
    assert.equal(body.boxSizing, "border-box", file);
    for (const side of [body.paddingTop, body.paddingRight, body.paddingBottom, body.paddingLeft])
      assert.equal(side, "64px", file);
    assert.equal(body.backgroundColor, "rgb(251, 251, 248)", file);
    assert.equal(body.color, "rgb(20, 33, 61)", file);
    assert.equal(body.fontSize, "32px", file);
    assert.match(body.fontFamily, /Noto Sans JP/, file);
    assert.equal(getComputedStyle(page.querySelector("h1")!).fontSize, "56px", file);
    for (const node of elements(page))
      assert.ok(
        parseFloat(getComputedStyle(node).fontSize) >= 28,
        `${file}: ${node.tagName} の文字が28pxより小さい`,
      );
    // 指定の書き方に漏れがないよう、書かれた文字の大きさもすべて px で28以上にする。
    for (const [, value] of html.matchAll(/font-size\s*:\s*([^;}"']+)/g)) {
      assert.match(value!.trim(), /^\d+(\.\d+)?px$/, file);
      assert.ok(parseFloat(value!) >= 28, `${file}: font-size ${value}`);
    }
  }
});

test("言葉に「<」や「&」を入れても、そのまま文字として載る", () => {
  const word = (n: number) => `<i>${n}&amp;</i>`;
  const input: Input = {
    beforeAfter: { before: [{ text: word(1) }], after: [{ text: word(2) }] },
    decide: [
      {
        question: word(3),
        options: [
          { name: word(4), description: word(5), recommended: true },
          { name: "別の案", description: "説明" },
        ],
      },
    ],
    check: [{ place: word(6), what: word(7) }],
  };
  for (const [file, numbers] of [
    [BEFORE_AFTER, [1, 2]],
    [DECIDE, [3, 4, 5]],
    [CHECK, [6, 7]],
  ] as const) {
    const page = figure(input, file);
    for (const n of numbers) assert.ok(visibleText(page.body).includes(word(n)), word(n));
    assert.equal(page.body.querySelector("i"), null, file);
  }
});

test("案の名前、見る場所、項目、問い、案の説明、見ることの6種類はどれも、上限ちょうどの文字数は作れて、1文字超えると、どこが超えたかを示して失敗する", () => {
  // どれも2番目に入れて、どこが超えたかを「図の見出し」「種類」「何番目」で示すことを確かめる。
  const cases: [string, number, string, (input: Input, value: string) => void][] = [
    ["案の名前", 16, "決めること", (i, v) => (i.decide[0]!.options[1]!.name = v)],
    ["見る場所", 16, "あなたが確かめること", (i, v) => (i.check[1]!.place = v)],
    ["項目", 24, "今 → 変更後", (i, v) => (i.beforeAfter.before[1]!.text = v)],
    ["項目", 24, "今 → 変更後", (i, v) => (i.beforeAfter.after[1]!.text = v)],
    ["問い", 24, "決めること", (i, v) => (i.decide[1]!.question = v)],
    ["案の説明", 24, "決めること", (i, v) => (i.decide[0]!.options[1]!.description = v)],
    ["見ること", 24, "あなたが確かめること", (i, v) => (i.check[1]!.what = v)],
  ];
  for (const [label, limit, heading, set] of cases) {
    for (const character of ["あ", "a"]) {
      const exact = character.repeat(limit);
      const figures = buildFigures(changed((input) => set(input, exact)));
      assert.ok(
        figures.some(({ html }) => html.includes(exact)),
        `${label}の${limit}字が、切り詰められずに載っていない`,
      );
      assertRejected(
        changed((input) => set(input, character.repeat(limit + 1))),
        [heading, label, "2番目"],
      );
    }
  }
});

test("個数の上限を超えると失敗する", () => {
  const items = (count: number) => Array.from({ length: count }, (_, i) => ({ text: `言葉${i}` }));
  for (const side of ["before", "after"] as const) {
    assert.doesNotThrow(() => buildFigures(changed((i) => (i.beforeAfter[side] = items(4)))));
    assertRejected(
      changed((i) => (i.beforeAfter[side] = items(5))),
      ["今 → 変更後", "項目"],
    );
  }

  const questions = (count: number) => Array.from({ length: count }, () => validInput().decide[0]!);
  assert.doesNotThrow(() => buildFigures(changed((i) => (i.decide = questions(3)))));
  assertRejected(
    changed((i) => (i.decide = questions(4))),
    ["決めること", "問い"],
  );

  const options = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      name: `名前${i}`,
      description: "説明",
      recommended: i === 0,
    }));
  assert.doesNotThrow(() => buildFigures(changed((i) => (i.decide[0]!.options = options(3)))));
  assertRejected(
    changed((i) => (i.decide[0]!.options = options(4))),
    ["決めること", "案"],
  );

  const rows = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ place: `場所${i}`, what: "見ること" }));
  assert.doesNotThrow(() => buildFigures(changed((i) => (i.check = rows(4)))));
  assertRejected(
    changed((i) => (i.check = rows(5))),
    ["あなたが確かめること"],
  );
});

test("案が1つ以下の問いや、おすすめが0個か2個以上の問いは、失敗する", () => {
  assertRejected(
    changed((i) => (i.decide[0]!.options = [i.decide[0]!.options[0]!])),
    ["決めること", "案"],
  );
  assertRejected(
    changed((i) => (i.decide[0]!.options = [])),
    ["決めること", "案"],
  );
  assertRejected(
    changed((i) => delete i.decide[0]!.options[0]!.recommended),
    ["決めること", "おすすめ"],
  );
  assertRejected(
    changed((i) => (i.decide[0]!.options[1]!.recommended = true)),
    ["決めること", "おすすめ"],
  );
});

test("一部の図だけを入力すると、その図だけが決まったファイル名で組み立てられる", () => {
  const { beforeAfter, decide, check } = validInput();
  const files = (input: object) => buildFigures(input).map(({ file }) => file);
  assert.deepEqual(files({ beforeAfter }), [BEFORE_AFTER]);
  assert.deepEqual(files({ decide }), [DECIDE]);
  assert.deepEqual(files({ check }), [CHECK]);
  assert.deepEqual(files({ check, beforeAfter }), [BEFORE_AFTER, CHECK]);
  assert.deepEqual(files({ beforeAfter, decide, check }), [BEFORE_AFTER, DECIDE, CHECK]);
});

test("項目が足りない入力、知らない図の種類や印は、失敗する", () => {
  const missing: [string, (input: any) => void][] = [
    ["今 → 変更後", (i) => delete i.beforeAfter.before],
    ["今 → 変更後", (i) => delete i.beforeAfter.after],
    ["今 → 変更後", (i) => delete i.beforeAfter.after[0].text],
    ["今 → 変更後", (i) => (i.beforeAfter.after[0].text = "")],
    ["決めること", (i) => (i.decide = [])],
    ["決めること", (i) => delete i.decide[0].question],
    ["決めること", (i) => delete i.decide[0].options],
    ["決めること", (i) => delete i.decide[0].options[0].name],
    ["決めること", (i) => delete i.decide[0].options[0].description],
    ["あなたが確かめること", (i) => (i.check = [])],
    ["あなたが確かめること", (i) => delete i.check[0].place],
    ["あなたが確かめること", (i) => delete i.check[0].what],
  ];
  for (const [heading, edit] of missing) assertRejected(changed(edit), [heading]);
  assertRejected({ ...validInput(), goal: [] }, ["goal"]);
  assertRejected(
    changed((i) => (i.beforeAfter.after[0]!.mark = "保留")),
    ["今 → 変更後", "保留"],
  );
});

test("図が1つもない入力は失敗する", () => {
  assertRejected({}, ["図"]);
  // 今と変更後は、片方だけなら空でもよい。両方が空の図は作らない。
  for (const side of ["before", "after"] as const)
    assert.doesNotThrow(() => buildFigures(changed((i) => (i.beforeAfter[side] = []))));
  assertRejected(
    changed((i) => (i.beforeAfter = { before: [], after: [] })),
    ["今 → 変更後"],
  );
});

async function fixture(context: TestContext, input: unknown) {
  const root = await mkdtemp(path.join(tmpdir(), "roulette-plan-figures-"));
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "input.json");
  await writeFile(file, JSON.stringify(input));
  return { root, file };
}

test("入力の一部に誤りがあると、コマンドはどの図のどこが誤りかを表示して失敗し、PNGを1枚も作らない", async (context) => {
  // 1枚目と3枚目は正しく、2枚目だけが誤り。
  const input = changed((i) => (i.decide[1]!.question = "あ".repeat(25)));
  const { root, file } = await fixture(context, input);
  const messages: string[] = [];
  let launched = 0;
  const status = await run(
    [file, path.join(root, "out")],
    async () => {
      launched += 1;
      throw new Error("テストではブラウザを起動しない");
    },
    (message) => messages.push(message),
  );
  assert.notEqual(status, 0);
  for (const part of ["決めること", "問い", "2番目"])
    assert.ok(
      messages.join("\n").includes(part),
      `表示に「${part}」がない: ${messages.join("\n")}`,
    );
  assert.equal(launched, 0, "入力の確認より先にブラウザを起動した");
  const created = await readdir(root, { recursive: true });
  assert.deepEqual(
    created.filter((name) => name.endsWith(".png")),
    [],
  );
});
