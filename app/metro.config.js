const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Recent Firebase JS SDK versions ship .cjs files behind package.json
// "exports" maps that Metro's package-exports resolution doesn't handle
// correctly, producing a cryptic "Component auth has not been registered
// yet" error even when Firebase Auth is never imported directly. Fix
// applied preemptively rather than reactively.
config.resolver.sourceExts.push("cjs");
config.resolver.unstable_enablePackageExports = false;

module.exports = config;
