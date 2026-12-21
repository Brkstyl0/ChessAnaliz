declare module 'virtual:opening-book' {
  const positions: ReadonlyMap<string, [maxPly: number, opening: string]>;
  export default positions;
}
