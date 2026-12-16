package main

import (
	"bytes"
	"os"
)

// The report is standalone and needs no live database or external scripts.
// JSON comes from encoding/json, which escapes '<' and prevents script injection.
func writeReplayHTML(path string, data []byte) error {
	page := `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Raft failure replay</title>
<style>body{font:15px system-ui;color:#19202b;max-width:1050px;margin:40px auto;padding:0 24px}h1{font-size:36px;letter-spacing:-1px}button{background:white;border:1px solid #ccd0d9;border-radius:8px;padding:9px 16px;cursor:pointer}input{width:100%}pre{white-space:pre-wrap;background:#f5f7fb;padding:16px;border-radius:12px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:10px;border-bottom:1px solid #eee}.cards{display:flex;gap:16px}.card{flex:1;border:1px solid #ccd0d9;border-radius:14px;padding:18px}.muted{color:#677184}select{padding:8px}</style>
<h1>Seeded failure replay</h1><p id="summary"></p><p class="muted">Logical-clock test of the actual Raft engine with private WAL files. This is recorded test evidence, not live gRPC traffic or a correctness proof.</p>
<div class="cards"><div class="card"><strong>Result</strong><p id="result"></p></div><div class="card"><strong>Operations</strong><p id="operations"></p></div><div class="card"><strong>Checks</strong><p id="checks"></p></div></div>
<p><button id="play">Play</button> <button id="pause">Pause</button> <button id="step">Step</button> <select id="filter"><option value="important">Faults and client responses</option><option value="all">All peer deliveries</option></select></p>
<input id="timeline" type="range" min="0" value="0"><p id="position"></p><pre id="event"></pre>
<h2>Faults in this run</h2><table><thead><tr><th>Tick</th><th>Shard</th><th>Event</th><th>Details</th></tr></thead><tbody id="faults"></tbody></table><h2>Trace fingerprint</h2><pre id="hash"></pre><p>Replay this schedule with the same code version and seed. Compare the SHA-256 fingerprint to check that logical histories and event order match.</p>
<script id="data" type="application/json">__REPORT__</script><script>
const r=JSON.parse(document.getElementById('data').textContent),$=id=>document.getElementById(id);let events=[],index=0,timer;
$('summary').textContent='Seed '+r.Config.Seed+' · runner v'+r.Version+' · '+r.Config.Shards+' shard(s)';$('result').textContent=r.Status+(r.Error?' · '+r.Error:'');$('operations').textContent=r.Completed+' completed, '+r.Unresolved+' unresolved';$('checks').textContent=r.Checks.join('; ');$('hash').textContent=r.TraceSHA256;
const show=()=>{const e=events[index];$('timeline').value=index;$('position').textContent='Event '+(index+1)+' / '+events.length;$('event').textContent=e?JSON.stringify(e,null,2):'No events';};const reset=()=>{events=r.Events.filter(e=>$('filter').value==='all'||e.Kind!=='deliver');index=0;$('timeline').max=Math.max(0,events.length-1);show()};$('filter').onchange=reset;$('timeline').oninput=e=>{index=+e.target.value;show()};$('step').onclick=()=>{index=Math.min(index+1,events.length-1);show()};$('play').onclick=()=>{clearInterval(timer);timer=setInterval(()=>{if(index>=events.length-1){clearInterval(timer);return}index++;show()},500)};$('pause').onclick=()=>clearInterval(timer);
for(const e of r.Events.filter(e=>!['deliver','invoke','response','drop'].includes(e.Kind))){const tr=document.createElement('tr');for(const v of [e.Tick,e.Shard+1,e.Kind,e.Detail]){const td=document.createElement('td');td.textContent=v;tr.appendChild(td)}$('faults').appendChild(tr)}reset();
</script></html>`
	return os.WriteFile(path, bytes.Replace([]byte(page), []byte("__REPORT__"), data, 1), 0600)
}
