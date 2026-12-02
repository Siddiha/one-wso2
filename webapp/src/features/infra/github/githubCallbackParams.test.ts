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
// KIND, either express or implied. See the License for the
// specific language governing permissions and limitations
// under the License.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    GITHUB_CALLBACK_PATH,
    consumeGitHubCallbackParams,
    stashGitHubCallbackParams,
} from "./githubCallbackParams";

function visit(url: string): void {
    window.history.replaceState(null, "", url);
}

describe("githubCallbackParams", () => {
    beforeEach(() => {
        sessionStorage.clear();
        visit("/");
        // Drain any in-memory handoff a previous case left behind.
        consumeGitHubCallbackParams();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("takes the parameters off the callback URL so the sign-in provider cannot see them", () => {
        visit(`${GITHUB_CALLBACK_PATH}?code=gh-code&state=gh-state`);

        stashGitHubCallbackParams();

        expect(window.location.search).toBe("");
        expect(window.location.pathname).toBe(GITHUB_CALLBACK_PATH);
        expect(consumeGitHubCallbackParams()).toEqual({
            code: "gh-code",
            state: "gh-state",
            error: null,
        });
    });

    it("carries a denial through", () => {
        visit(`${GITHUB_CALLBACK_PATH}?error=access_denied&state=gh-state`);

        stashGitHubCallbackParams();

        expect(window.location.search).toBe("");
        expect(consumeGitHubCallbackParams()).toEqual({
            code: null,
            state: "gh-state",
            error: "access_denied",
        });
    });

    it("leaves every other route alone, including the sign-in callback at the root", () => {
        visit("/?code=idp-code&state=idp-state");

        stashGitHubCallbackParams();

        expect(window.location.search).toBe("?code=idp-code&state=idp-state");
        expect(sessionStorage.getItem("gh_callback_params")).toBeNull();
    });

    it("reads the URL when nothing was stashed", () => {
        visit(`${GITHUB_CALLBACK_PATH}?code=gh-code&state=gh-state`);

        expect(consumeGitHubCallbackParams()).toEqual({
            code: "gh-code",
            state: "gh-state",
            error: null,
        });
    });

    it("stashes a differently cased callback path, which the router still matches", () => {
        visit("/infra/GitHub/callback?code=gh-code&state=gh-state");

        stashGitHubCallbackParams();

        expect(window.location.search).toBe("");
        expect(consumeGitHubCallbackParams()).toEqual({
            code: "gh-code",
            state: "gh-state",
            error: null,
        });
    });

    it("still clears the query and hands over when session storage refuses the write", () => {
        const setItem = vi
            .spyOn(Storage.prototype, "setItem")
            .mockImplementation(() => {
                throw new DOMException("quota exceeded", "QuotaExceededError");
            });
        visit(`${GITHUB_CALLBACK_PATH}?code=gh-code&state=gh-state`);

        expect(() => stashGitHubCallbackParams()).not.toThrow();

        expect(window.location.search).toBe("");
        setItem.mockRestore();
        expect(consumeGitHubCallbackParams()).toEqual({
            code: "gh-code",
            state: "gh-state",
            error: null,
        });
    });

    it("is single use, so StrictMode's second effect run finds nothing", () => {
        visit(`${GITHUB_CALLBACK_PATH}?code=gh-code&state=gh-state`);
        stashGitHubCallbackParams();

        expect(consumeGitHubCallbackParams().code).toBe("gh-code");
        expect(consumeGitHubCallbackParams()).toEqual({ code: null, state: null, error: null });
    });
});
