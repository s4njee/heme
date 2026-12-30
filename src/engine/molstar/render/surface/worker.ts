import { type AreaJob, computeAreas } from '../../structure/area';
import { computeContour, type Contour, type ContourJob } from '../../structure/density';
import { computeMist, type MistCells, type MistJob } from '../../structure/mist';
import { computeFieldLines, type FieldJob, type FieldLines } from '../../structure/field-lines';
import { computeHollows, type HollowJob, type Hollows } from '../../structure/hollows';
import { computePotential, type PotentialJob } from '../../structure/electrostatics';
import { computeSurface, type SurfaceJob, type SurfaceResult } from './compute';

/** What the worker can compute, and what each takes and gives. */
export interface Jobs {
  surface: { job: SurfaceJob; result: SurfaceResult };
  area: { job: AreaJob; result: Float32Array<ArrayBuffer> };
  potential: { job: PotentialJob; result: Float32Array<ArrayBuffer> };
  field: { job: FieldJob; result: FieldLines | null };
  hollows: { job: HollowJob; result: Hollows | null };
  contour: { job: ContourJob; result: Contour };
  mist: { job: MistJob; result: MistCells | null };
}

export type Request = {
  [K in keyof Jobs]: { readonly number: number; readonly kind: K; readonly job: Jobs[K]['job'] };
}[keyof Jobs];

export type Reply =
  | { readonly number: number; readonly result: Jobs[keyof Jobs]['result'] }
  | { readonly number: number; readonly error: string };

const scope = self as unknown as {
  onmessage: (event: MessageEvent<Request>) => void;
  postMessage(reply: Reply, transfer?: Transferable[]): void;
};

scope.onmessage = async ({ data }) => {
  const { number } = data;
  try {
    const result = await work(data);
    const arrays = (result instanceof Float32Array ? [result] : Object.values(result ?? {})).filter(
      (part) => ArrayBuffer.isView(part),
    );
    const buffers = new Set(arrays.map((array) => array.buffer));
    scope.postMessage({ number, result }, [...buffers] as Transferable[]);
  } catch (error) {
    scope.postMessage({ number, error: error instanceof Error ? error.message : String(error) });
  }
};

function work(
  request: Request,
): Jobs[keyof Jobs]['result'] | Promise<Jobs['surface' | 'contour']['result']> {
  switch (request.kind) {
    case 'surface':
      return computeSurface(request.job);
    case 'potential':
      return computePotential(request.job);
    case 'field':
      return computeFieldLines(request.job);
    case 'hollows':
      return computeHollows(request.job);
    case 'area':
      return computeAreas(request.job);
    case 'contour':
      return computeContour(request.job);
    case 'mist':
      return computeMist(request.job);
  }
}
