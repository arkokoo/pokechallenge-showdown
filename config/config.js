'use strict';

// Load all defaults from upstream config-example.js so future Showdown rebases stay seamless
Object.assign(exports, require('./config-example'));

exports.port = 8000;
exports.bindaddress = '0.0.0.0';

// Local POC guest mode: allow renaming without external loginserver auth
exports.noguestsecurity = true;

// Keep local Docker container lightweight
exports.subprocesses = {
	network: 1,
	simulator: 1,
	validator: 1,
	verifier: 0,
	localartemis: 0,
	remoteartemis: 0,
	friends: 0,
	chatdb: 0,
	modlog: 0,
	pm: 0,
	battlesearch: 0,
	datasearch: 0,
};

exports.crashguard = true;
exports.logmain = false;
exports.logchat = false;
exports.logchallenges = false;
exports.loguserstats = false;
exports.allowrequestingties = true;
