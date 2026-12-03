// Minimal typings for poly-decomp (concave polygon decomposition used by
// Matter.Bodies.fromVertices). Only what the port calls is declared.

declare module 'poly-decomp' {
  interface DecomposedPolygon {
    simple: boolean;
    convex: boolean;
    concave: boolean;
    barrels: number[];
    area: number;
  }
  interface DecompStatic {
    makeCCW(polygon: number[][]): void;
    quickDecomp(polygon: number[][]): number[][][];
    decomp(polygon: number[][]): number[][][] | false;
    isSimple(polygon: number[][]): boolean;
    isClockWise(polygon: number[][]): boolean;
  }
  const decomp: DecompStatic;
  export default decomp;
}
