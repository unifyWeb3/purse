import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { OtherJudge } from "./OtherJudge";

it("asks for another judge's mark, says why, and shows only the judge's own", () => {
  const marks = ["1111 1111 1111 1111 1111", "2222 2222 2222 2222 2222", "3333 3333 3333 3333 3333"];
  const html = renderToStaticMarkup(<OtherJudge label="Check" names={["Ife", "Bayo", "Kemi"]} marks={marks} seat={1} />);
  expect(html).toContain("the sponsor could work out your scores. One real judge who scores too prevents that.");
  expect(html).toContain(marks[1]);
  expect(html).not.toContain(marks[0]);
  expect(html).not.toContain(marks[2]);
});
