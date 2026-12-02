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

/**
 * GitHub returns to the callback route with `?code=&state=`, and that is a full
 * page load, so the whole app boots on that URL. The sign-in provider wraps the
 * app and treats any `?code=&state=` it finds at boot as its own authorization
 * code, so it posts GitHub's code to the IdP's token endpoint and sign-in fails
 * with `invalid_grant`. Clearing the query from the callback page's effect is
 * too late — the provider has already mounted.
 *
 * So the parameters are taken out of the URL by the app entry, before the first
 * render, and the callback page reads them from here.
 */

export const GITHUB_CALLBACK_PATH = "/infra/github/callback";

const STASH_KEY = "gh_callback_params";

export interface GitHubCallbackParams {
    code: string | null;
    state: string | null;
    error: string | null;
}

const EMPTY: GitHubCallbackParams = { code: null, state: null, error: null };

/**
 * Handed over in memory when session storage refuses the write. The entry and
 * the callback page run in the same document, so this survives the hop between
 * them; it is only lost on a reload, which also loses a single-use code anyway.
 */
let handoff: GitHubCallbackParams | null = null;

/**
 * Move the GitHub callback parameters from the URL into session storage.
 * Call at module scope in the app entry, before anything renders.
 */
export function stashGitHubCallbackParams(): void {
    // The router matches routes case-insensitively, so a redirect URL configured
    // as /infra/GitHub/callback reaches the same page and must be stashed too.
    if (window.location.pathname.toLowerCase() !== GITHUB_CALLBACK_PATH) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("code") && !params.has("state") && !params.has("error")) return;
    const stashed: GitHubCallbackParams = {
        code: params.get("code"),
        state: params.get("state"),
        error: params.get("error"),
    };
    // A storage write can throw — an exhausted quota, or a browser that blocks
    // storage outright. This runs before the first render, so an error escaping
    // here would leave the page blank. Keep the parameters in memory instead,
    // and clear the query either way: a code left in the URL is the whole bug.
    try {
        sessionStorage.setItem(STASH_KEY, JSON.stringify(stashed));
    } catch {
        handoff = stashed;
    }
    window.history.replaceState(null, "", window.location.pathname);
}

/**
 * The parameters the entry stashed, or whatever is still on the URL when it did
 * not run. Single use.
 */
export function consumeGitHubCallbackParams(): GitHubCallbackParams {
    if (handoff) {
        const held = handoff;
        handoff = null;
        return held;
    }
    let raw: string | null = null;
    try {
        raw = sessionStorage.getItem(STASH_KEY);
        sessionStorage.removeItem(STASH_KEY);
    } catch {
        raw = null;
    }
    if (raw) {
        try {
            const parsed = JSON.parse(raw) as Partial<GitHubCallbackParams>;
            return {
                code: parsed.code ?? null,
                state: parsed.state ?? null,
                error: parsed.error ?? null,
            };
        } catch {
            return EMPTY;
        }
    }
    const params = new URLSearchParams(window.location.search);
    return {
        code: params.get("code"),
        state: params.get("state"),
        error: params.get("error"),
    };
}
