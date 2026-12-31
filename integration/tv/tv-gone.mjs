// SPDX-License-Identifier: GPL-2.0-only
// Inlined into the provider listener. Keep this function self-contained.
export function isGoneNotice(heading, text) {
    return /^\s*(?:HTTP\s+)?410\s+Gone\b/i.test(heading) ||
        (/\bAn Error Occurred\b/i.test(heading) &&
         /\bserver returned\s+(?:a\s+)?["'“]?410\s+Gone\b/i.test(text));
}
