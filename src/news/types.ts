/** Something scheduled that often moves prices. */
export interface NewsEvent {
  /** Unix seconds */
  time: number;
  title: string;
  currency: string;
  /** The publisher names the day but not the minute */
  isAbout?: boolean;
  /** Worked out from earlier years: the days that are likely, since 1970 */
  likely?: { from: number; to: number };
}

/** One publisher's own calendar. */
export interface NewsSource {
  id: string;
  name: string;
  currency: string;
  /** What it announces, such as "Interest rate decisions" */
  covers: string;
  url: string;
  /** False for publishers that don't let programs read their site. Their dates were copied by hand. */
  isAutomatic: boolean;
  /** When the dates were last read from the publisher, in unix seconds */
  checkedAt: number;
  /** Nothing is known after this moment */
  until: number;
  events: NewsEvent[];
}

export interface NewsFile {
  version: 1;
  sources: NewsSource[];
}
