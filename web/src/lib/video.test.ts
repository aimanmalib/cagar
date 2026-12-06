import { describe, expect, it } from "vitest";
import { demoVideo } from "./video";

const ID = "dQw4w9WgXcQ";
const embed = { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${ID}?rel=0` };

describe("demoVideo", () => {
  it("plays every common YouTube link in the privacy-enhanced player", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&t=12s`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}`,
      `https://youtu.be/${ID}?si=share`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
    ]) expect(demoVideo(url), url).toEqual(embed);
  });

  it("keeps any other https URL as a file for the video element", () => {
    expect(demoVideo("https://example.com/demo.mp4")).toEqual({ kind: "file", src: "https://example.com/demo.mp4" });
  });

  it("plays nothing for empty, non-https or id-less addresses", () => {
    for (const url of ["", "not a url", "http://example.com/demo.mp4", "https://www.youtube.com/", "https://youtu.be/short", "https://www.youtube.com/watch?v=<script>"]) {
      expect(demoVideo(url), url).toBeNull();
    }
  });
});
