import { describe, expect, it } from 'vitest';
import { LAUNCH_METRICS, metricDef } from './metrics.js';
import { CHALLENGE_TEMPLATES } from './templates.js';

describe('challenge templates', () => {
  it('use launch metrics and a way of winning each metric allows', () => {
    for (const t of CHALLENGE_TEMPLATES) {
      expect(LAUNCH_METRICS).toContain(t.metric);
      expect(metricDef(t.metric).scoring).toContain(t.scoring);
    }
  });

  it('have unique ids', () => {
    const ids = CHALLENGE_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
