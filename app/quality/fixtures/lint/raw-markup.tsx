export function RawMarkup(props: { readonly text: string }) {
  return <div dangerouslySetInnerHTML={{ __html: props.text }} />;
}
