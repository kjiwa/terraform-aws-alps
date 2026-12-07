import assert from "node:assert/strict";
import { test } from "node:test";

import { handler } from "../bridge/handler.mjs";

test("the placeholder answers 501", async () => {
  const response = await handler({});
  assert.equal(response.statusCode, 501);
});
