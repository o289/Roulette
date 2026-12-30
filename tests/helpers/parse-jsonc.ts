/** wrangler.jsonc などの JSONC を、コメントと末尾カンマを消して読む。文字列の中身は変えない。 */
export function parseJsonc(source: string) {
  const strip = (text: string, pattern: RegExp) =>
    text.replace(pattern, (_, string: string | undefined) => string ?? "");
  const uncommented = strip(source, /("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g);
  return JSON.parse(strip(uncommented, /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g));
}
