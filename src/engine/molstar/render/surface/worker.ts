import { type AreaJob, computeAreas } from '../../structure/area';
import { computeContour, type Contour, type ContourJob } from '../../structure/density';
import { computePotential, type PotentialJob } from '../../structure/electrostatics';
import { computeSurface, type SurfaceJob, type SurfaceResult } from './compute';

/** What the worker can compute, and what each takes and gives. */
export interface Jobs {
  surface: { job: SurfaceJob; result: SurfaceResult };
  area: { job: AreaJob; result: Float32Array<ArrayBuffer> };
  potential: { job: PotentialJob; result: Float32Array<ArrayBuffer> };
  contour: { job: ContourJob; result: Contour };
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
    const arrays: Float32Array[] =
      result instanceof Float32Array ? [result] : Object.values(result);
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
    case 'area':
      return computeAreas(request.job);
    case 'contour':
      return computeContour(request.job);
  }
}
