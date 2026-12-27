/** One picture of a video, compressed. */
export interface Sample {
  readonly data: Uint8Array;
  /** Whether it can be shown without the ones before it. */
  readonly isKey: boolean;
}

export interface Track {
  readonly width: number;
  readonly height: number;
  /** Pictures a second. */
  readonly frameRate: number;
  readonly samples: readonly Sample[];
}
