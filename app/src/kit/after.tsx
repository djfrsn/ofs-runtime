/** Words that go on after others on their line, "· 38s": on a phone they stand below, without the dot. */
import "./after.css";

export function After({ text }: { readonly text: string }) {
  const [, dot, rest] = /^(\s*·\s+)(.*)$/s.exec(text) ?? [];
  if (dot === undefined) return text;
  return (
    <>
      <span className="ofs-after-dot">{dot}</span>
      {rest}
    </>
  );
}
