import { z } from 'zod';

const SUHU_SETS = ['dingin', 'normal', 'panas'];
const KELEMBAPAN_SETS = ['kering', 'normal', 'lembap'];
const PWM_SETS = ['rendah', 'sedang', 'tinggi'];

function createSetSchema(setNames, universeMinMaxPath) {
  return z.record(z.string(), z.unknown()).superRefine((obj, ctx) => {
    for (const name of setNames) {
      if (!(name in obj)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Himpunan "${name}" wajib ada`,
        });
      }
    }
  });
}

const membershipSetSchema = z
  .object({
    type: z.enum(['trapezoid', 'triangle']),
    points: z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()]),
  })
  .refine(
    ({ points: [a, b, c, d] }) => a <= b && b <= c && c <= d,
    { message: 'Titik fungsi keanggotaan (a, b, c, d) harus tidak menurun (a <= b <= c <= d)' }
  );

function createVariableSchema(expectedSets) {
  return z
    .object({
      universe: z.tuple([z.number().finite(), z.number().finite()]).refine(
        ([min, max]) => min < max,
        { message: 'Batas bawah universe harus lebih kecil dari batas atas' }
      ),
      unit: z.string().min(1).optional(),
      sets: z.record(z.string(), membershipSetSchema),
    })
    .superRefine((val, ctx) => {
      const [uMin, uMax] = val.universe;
      for (const name of expectedSets) {
        if (!val.sets[name]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sets', name],
            message: `Himpunan "${name}" wajib ada`,
          });
        }
      }
      for (const [setName, setDef] of Object.entries(val.sets)) {
        const outOfBounds = setDef.points.some((p) => p < uMin || p > uMax);
        if (outOfBounds) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sets', setName, 'points'],
            message: `Semua titik himpunan "${setName}" harus berada di dalam universe [${uMin}, ${uMax}]`,
          });
        }
      }
    });
}

const ruleSchema = z.object({
  suhu: z.enum(['dingin', 'normal', 'panas']),
  kelembapan: z.enum(['kering', 'normal', 'lembap']),
  output: z.enum(['rendah', 'sedang', 'tinggi']),
});

export const fuzzyDefinitionSchema = z
  .object({
    variables: z.object({
      suhu: createVariableSchema(SUHU_SETS),
      kelembapan: createVariableSchema(KELEMBAPAN_SETS),
      pwm_kipas: createVariableSchema(PWM_SETS),
    }),
    rules: z.array(ruleSchema).length(9, { message: 'Rule base harus tepat 9 aturan' }),
    defuzzification: z.object({
      method: z.literal('centroid'),
      resolution: z.number().finite().positive().max(10),
    }),
  })
  .superRefine((val, ctx) => {
    const seen = new Set();
    for (let i = 0; i < val.rules.length; i++) {
      const r = val.rules[i];
      const key = `${r.suhu}|${r.kelembapan}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rules', i],
          message: `Kombinasi aturan (${r.suhu}, ${r.kelembapan}) duplikat`,
        });
      }
      seen.add(key);
    }
    if (seen.size !== 9) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rules'],
        message: 'Rule base harus mencakup 9 kombinasi lengkap tanpa duplikat',
      });
    }
  });

// Menghindari peringatan unused variable jika tidak dipakai
void createSetSchema;
