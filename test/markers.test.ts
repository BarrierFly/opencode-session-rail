import { describe, expect, test } from "bun:test"
import { Calibration } from "../src/rail/calibration.ts"
import { buildMarkers, estimatePositions, type MarkerMessage } from "../src/rail/markers.ts"
import type { MountedRow } from "../src/types.ts"

function row(rowID: string, messageID: string, contentY: number, height = 1, partID?: string): MountedRow {
  return {
    rowID,
    messageID,
    ...(partID === undefined ? {} : { partID }),
    screenY: contentY,
    height,
    contentY,
  }
}

const messages: MarkerMessage[] = [
  { id: "m1", type: "user", text: "hello world" },
  {
    id: "m2",
    type: "assistant",
    content: [
      { type: "text", text: "hi there" },
      { type: "tool", id: "p1", name: "read" },
    ],
  },
  { id: "m3", type: "user", text: "again" },
  { id: "m4", type: "assistant", content: [] },
]

describe("session markers", () => {
  test("user markers use exact calibrated positions", () => {
    const calibration = new Calibration()
    calibration.observe(
      [
        row("m1", "m1", 0, 2),
        row("session-part:m2:p0", "m2", 2, 5, "p0"),
        row("m3", "m3", 7, 1),
      ],
      "sig",
      80,
    )
    const markers = buildMarkers({ messages, calibration, contentHeight: 20, mode: "user" })
    expect(markers.map((marker) => [marker.messageID, marker.contentY])).toEqual([
      ["m1", 0],
      ["m3", 7],
    ])
    expect(markers[0]!.title).toBe("hello world")
  })

  test("assistant turns interpolate beyond the last calibrated message", () => {
    const calibration = new Calibration()
    calibration.observe(
      [
        row("m1", "m1", 0, 2),
        row("session-part:m2:p0", "m2", 2, 5, "p0"),
        row("m3", "m3", 7, 1),
      ],
      "sig",
      80,
    )
    const markers = buildMarkers({ messages, calibration, contentHeight: 20, mode: "turn" })
    expect(markers.map((marker) => [marker.messageID, marker.contentY])).toEqual([
      ["m2", 2],
      ["m4", 10.5],
    ])
  })

  test("tool markers use their part row when it is mounted", () => {
    const calibration = new Calibration()
    calibration.observe(
      [
        row("m1", "m1", 0, 2),
        row("session-part:m2:p0", "m2", 2, 2, "p0"),
        row("session-part:m2:p1", "m2", 4, 3, "p1"),
        row("m3", "m3", 7, 1),
      ],
      "sig",
      80,
    )
    const markers = buildMarkers({ messages, calibration, contentHeight: 20, mode: "all" })
    const tool = markers.find((marker) => marker.kind === "tool")
    expect(tool?.messageID).toBe("m2")
    expect(tool?.partID).toBe("p1")
    expect(tool?.contentY).toBe(4)
    expect(tool?.title).toBe("Tool: read")
  })

  test("falls back to ordinal spacing without calibration", () => {
    const calibration = new Calibration()
    const markers = buildMarkers({ messages, calibration, contentHeight: 100, mode: "user" })
    expect(markers.map((marker) => marker.contentY)).toEqual([0, 50])
  })

  test("positions stay monotonic", () => {
    const calibration = new Calibration()
    calibration.observe([row("m1", "m1", 10, 1), row("m3", "m3", 10, 1)], "sig", 80)
    const positions = estimatePositions(messages, calibration, 20)
    for (let index = 1; index < positions.length; index++) {
      expect(positions[index]!).toBeGreaterThanOrEqual(positions[index - 1]!)
    }
  })

  test("calibration clears when the message signature changes or content reflows", () => {
    const calibration = new Calibration()
    calibration.observe([row("m1", "m1", 0, 1)], "sig-a", 80)
    expect(calibration.messageStart("m1")).toBe(0)

    calibration.observe([row("m1", "m1", 0, 1)], "sig-a", 80)
    expect(calibration.messageStart("m1")).toBe(0)

    calibration.observe([row("m1", "m1", 0, 1)], "sig-b", 80)
    expect(calibration.messageStart("m1")).toBe(0)
    expect(calibration.stats().messages).toBe(1)

    calibration.observe([row("m1", "m1", 4, 1)], "sig-b", 80)
    expect(calibration.messageStart("m1")).toBe(4)

    calibration.observe([row("m1", "m1", 9, 1)], "sig-b", 80)
    expect(calibration.messageStart("m1")).toBe(9)
  })
})