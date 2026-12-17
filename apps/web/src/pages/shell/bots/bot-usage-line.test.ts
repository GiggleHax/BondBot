import { expect, it } from "vitest";
import { usageReadings } from "./bot-usage-line";

const GIB = 1024 ** 3;

it("gives short RAM, CPU, and SPACE readings, coloured by how full they are", () => {
  expect(
    usageReadings(
      { memoryBytes: 3.6 * GIB, memoryLimitBytes: 4 * GIB, cpuPercent: 8 },
      {
        usedBytes: 2.1 * GIB,
        limitBytes: 5 * GIB,
        usedPercent: 42,
        hostFreeBytes: 20 * GIB,
        hostTotalBytes: 50 * GIB,
        warning: false,
        hostLow: false,
      },
    ),
  ).toEqual([
    { label: "RAM", value: "3.6 GB", tone: "text-destructive", share: 0.9 },
    { label: "CPU", value: "8%", tone: "text-success", share: 0.08 },
    { label: "SPACE", value: "42% · 5 GB", tone: "text-success", share: 0.42 },
  ]);
});

it("shows unmeasured space percentage as a dash with the total allowance, even while stopped", () => {
  expect(
    usageReadings(null, {
      usedBytes: null,
      limitBytes: 10 * GIB,
      usedPercent: null,
      hostFreeBytes: null,
      hostTotalBytes: null,
      warning: false,
      hostLow: false,
    }),
  ).toEqual([{ label: "SPACE", value: "— · 10 GB", tone: "text-muted-foreground", share: null }]);
});
