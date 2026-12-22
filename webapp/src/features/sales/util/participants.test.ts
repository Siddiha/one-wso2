// Copyright (c) 2026 WSO2 LLC. (https://www.wso2.com).
//
// WSO2 LLC. licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.

import { describe, expect, it } from "vitest";
import { groupParticipants, isInternalEmail } from "./participants";

describe("isInternalEmail", () => {
  it("takes both of our domains, in any case and on a subdomain", () => {
    expect(isInternalEmail("am@wso2.com")).toBe(true);
    expect(isInternalEmail("AM@ChoreoLabs.com")).toBe(true);
    expect(isInternalEmail("am@eu.wso2.com")).toBe(true);
  });

  it("does not take a domain that only contains ours", () => {
    expect(isInternalEmail("am@wso2.com.example.net")).toBe(false);
    expect(isInternalEmail("am@notchoreolabs.com")).toBe(false);
    expect(isInternalEmail("eliezer@ailos.example.com")).toBe(false);
    expect(isInternalEmail("choreolabs.com")).toBe(false);
  });
});

describe("groupParticipants", () => {
  it("moves a choreolabs.com colleague filed as external to ours", () => {
    expect(groupParticipants("", "joaok@choreolabs.com, eliezer@ailos.example.com, adriano@choreolabs.com")).toEqual({
      internal: ["joaok@choreolabs.com", "adriano@choreolabs.com"],
      external: ["eliezer@ailos.example.com"],
    });
  });

  it("keeps the internal list as it is, first", () => {
    expect(groupParticipants("am@wso2.com", "se@choreolabs.com")).toEqual({
      internal: ["am@wso2.com", "se@choreolabs.com"],
      external: [],
    });
  });

  it("is empty for empty lists", () => {
    expect(groupParticipants(null, undefined)).toEqual({ internal: [], external: [] });
  });
});
