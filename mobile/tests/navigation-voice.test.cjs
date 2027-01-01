/* global __dirname */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function harness(native) {
 const source=fs.readFileSync(path.join(__dirname,'../src/lib/navigation-voice.ts'),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 const module={exports:{}};
 vm.runInNewContext(`(function(require,module,exports){${code}\n})`,{setTimeout})(()=>({requireOptionalNativeModule:()=>native}),module,module.exports);
 return module.exports;
}
test('muting during speech initialization cancels the obsolete instruction',async()=>{
 let finish, spoken=0, stopped=0;
 const voice=harness({initialize:()=>new Promise(resolve=>{finish=resolve;}),speak:async()=>{spoken++;return true;},stop:async()=>{stopped++;}});
 const pending=voice.speakNavigation('Turn left');
 voice.stopNavigationVoice(); finish(true);
 assert.equal(await pending,false); assert.equal(spoken,0); assert.equal(stopped,1);
});
test('missing speech module fails gracefully',async()=>{
 assert.equal(await harness(null).speakNavigation('Turn left'),false);
});
