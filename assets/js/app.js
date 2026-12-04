"use strict";

const $=id=>document.getElementById(id);
const today=()=>{let d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`};
const monthNow=()=>today().slice(0,7);
const money=n=>"Rs. "+Math.round(Number(n)||0).toLocaleString("en-PK");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const load=(key,fallback)=>{try{return JSON.parse(localStorage.getItem("hr_"+key))??fallback}catch{return fallback}};
let employees=load("employees",[
{id:"EMP001",name:"Ali",department:"Administration",designation:"Employee",salary:40000,status:"Active",joining:today(),leaveBalance:14,shift:"SHIFT01"},
{id:"EMP002",name:"Ahmed",department:"Administration",designation:"Employee",salary:40000,status:"Active",joining:today(),leaveBalance:14,shift:"SHIFT01"},
{id:"EMP003",name:"Hamza",department:"Administration",designation:"Employee",salary:40000,status:"Active",joining:today(),leaveBalance:14,shift:"SHIFT01"},
{id:"EMP004",name:"Usman",department:"Administration",designation:"Employee",salary:40000,status:"Active",joining:today(),leaveBalance:14,shift:"SHIFT01"},
{id:"EMP005",name:"Bilal",department:"Administration",designation:"Employee",salary:40000,status:"Active",joining:today(),leaveBalance:14,shift:"SHIFT01"}]);
let attendance=load("attendance",[
{id:"EMP001",date:today(),in:"08:55",out:"17:00"},
{id:"EMP002",date:today(),in:"09:25",out:"17:00"},
{id:"EMP003",date:today(),in:"09:45",out:"17:00"},
{id:"EMP004",date:today(),in:"09:05",out:"17:00"}]);
let leaves=load("leaves",[]);
let shifts=load("shifts",[{id:"SHIFT01",name:"Day Shift",start:"09:00",end:"17:00",grace:15}]);
let adjustments=load("adjustments",{});
let users=load("users",[{name:"Administrator",role:"Admin"}]);
let notifications=load("notifications",[]);
let activities=load("activities",[]);
let settings=load("settings",{company:"My Company",currency:"PKR",workingDays:26,defaultSalary:40000,late:"09:16",veryLate:"09:31",critical:"10:01",grace:15});
let workingDays=load("workingDays",[1,2,3,4,5,6]);
let lastReport=[];

function persist(){
 for(const [k,v] of Object.entries({employees,attendance,leaves,shifts,adjustments,users,notifications,activities,settings,workingDays}))localStorage.setItem("hr_"+k,JSON.stringify(v));
}
function log(action){activities.unshift({date:new Date().toLocaleString(),action});activities=activities.slice(0,300);persist()}
function notify(message){notifications.unshift({date:new Date().toLocaleString(),message,read:false});persist()}
function employee(id){return employees.find(e=>e.id===id)}
function timeMinutes(t){if(!t)return null;let [h,m]=t.split(":").map(Number);return h*60+m}
function shift(e){return shifts.find(s=>s.id===e?.shift)||shifts[0]}
function classification(e,t){
 if(!t)return "Absent";
 let n=timeMinutes(t),s=shift(e),start=timeMinutes(s?.start||"09:00"),grace=Number(s?.grace??settings.grace);
 if(n<start)return "Early Arrival";
 if(n<=start+grace)return "Grace Period";
 if(n<timeMinutes(settings.very))return "Late";
 if(n<timeMinutes(settings.critical))return "Very Late";
 return "Critical Late";
}
function badge(s){let c=s==="Absent"||s==="Rejected"?"absent":s==="Pending"?"pending":["Late","Very Late","Critical Late","Grace Period"].includes(s)?"late":"";return `<span class="badge ${c}">${esc(s)}</span>`}
function duration(a,b){if(!a||!b)return 0;let n=timeMinutes(b)-timeMinutes(a);if(n<0)n+=1440;return Math.round(n/60*100)/100}
function activeEmployees(){return employees.filter(e=>e.status==="Active")}
function fillSelects(){
 for(let id of ["aEmployee","lEmployee","pEmployee","rEmployee"]){
  let el=$(id);if(!el)continue;let old=el.value;
  el.innerHTML=(id==="rEmployee"?'<option value="ALL">All Employees</option>':"")+employees.map(e=>`<option value="${esc(e.id)}">${esc(e.id)} - ${esc(e.name)}</option>`).join("");
  if(old)el.value=old;
 }
 $("eShift").innerHTML=shifts.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
}
function showSection(id){
 document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id===id));
 document.querySelectorAll("nav a").forEach(a=>a.classList.toggle("active",a.getAttribute("href")==="#"+id));
 $("pageTitle").textContent=document.querySelector(`nav a[href="#${id}"]`)?.textContent.trim()||id;
 location.hash=id;
}
$("navigation").addEventListener("click",e=>{let a=e.target.closest("a");if(a){e.preventDefault();showSection(a.hash.slice(1))}});
function toggle(id){$(id).classList.toggle("hidden")}
function renderDashboard(){
 let d=today(),active=activeEmployees(),todayRows=attendance.filter(a=>a.date===d);
 let present=active.filter(e=>todayRows.some(a=>a.id===e.id&&a.in)).length;
 let late=todayRows.filter(a=>["Late","Very Late","Critical Late"].includes(classification(employee(a.id),a.in))).length;
 let onleave=leaves.filter(l=>l.status==="Approved"&&l.start<=d&&l.end>=d).length;
 $("totalEmployees").textContent=active.length;$("presentCount").textContent=present;
 $("absentCount").textContent=Math.max(0,active.length-present-onleave);
 $("lateCount").textContent=late;$("leaveCount").textContent=onleave;
 $("attendancePercent").textContent=active.length?Math.round(present/active.length*100)+"%":"0%";
 let totals=payrollRows(monthNow());
 $("payrollExpense").textContent=money(totals.reduce((s,r)=>s+r.net,0));
 $("deductions").textContent=money(totals.reduce((s,r)=>s+r.deduction,0));
 $("todayOverview").innerHTML=active.map(e=>{let a=todayRows.find(x=>x.id===e.id);return `<p>${esc(e.name)} · ${badge(a?classification(e,a.in):"Absent")}</p>`}).join("")||"No employees";
}
function openEmployee(id){
 if(!id){return;}
 let e=employee(id);
 $("employeeForm").classList.remove("hidden");
 $("employeeFormTitle").textContent=e?"Edit Employee":"Add Employee";
 $("eId").value=e?.id||"";
 $("eName").value=e?.name||"";$("ePhone").value=e?.phone||"";$("eEmail").value=e?.email||"";
 $("eCnic").value=e?.cnic||"";$("eDepartment").value=e?.department||"";
 $("eDesignation").value=e?.designation||"";$("eJoining").value=e?.joining||today();
 $("eSalary").value=e?.salary??settings.defaultSalary;$("eStatus").value=e?.status||"Active";
 $("eLeaveBalance").value=e?.leaveBalance??14;$("eShift").value=e?.shift||shifts[0]?.id||"";
}
function closeEmployee(){$("employeeForm").classList.add("hidden")}
function saveEmployee(){
 let id=$("eId").value,name=$("eName").value.trim(),salary=Number($("eSalary").value);
 if(!name||!Number.isFinite(salary)||salary<=0){alert("Enter a valid employee name and salary.");return}
 let data={name,phone:$("ePhone").value,email:$("eEmail").value,cnic:$("eCnic").value,department:$("eDepartment").value,designation:$("eDesignation").value,joining:$("eJoining").value,salary,status:$("eStatus").value,leaveBalance:Number($("eLeaveBalance").value)||0,shift:$("eShift").value};
 if(!id || !employee(id)){alert("Adding new employees is disabled. Select an existing employee to edit.");return;} Object.assign(employee(id),data);
 persist();log((id?"Updated ":"Added ")+name);closeEmployee();renderAll();
}
function deleteEmployee(id){
 let e=employee(id);if(!e||!confirm(`Delete ${e.name}? Related records will also be deleted.`))return;
 employees=employees.filter(x=>x.id!==id);attendance=attendance.filter(x=>x.id!==id);leaves=leaves.filter(x=>x.id!==id);persist();log("Deleted employee "+id);renderAll();
}
function renderEmployees(){
 let q=($("employeeSearch").value||"").toLowerCase();
 $("employeeTable").innerHTML=employees.filter(e=>[e.id,e.name,e.department,e.designation].join(" ").toLowerCase().includes(q)).map(e=>`<tr><td>${esc(e.id)}</td><td>${esc(e.name)}</td><td>${esc(e.department)}</td><td>${esc(e.designation)}</td><td>${money(e.salary)}</td><td>${badge(e.status)}</td><td class="employee-actions"><button onclick="viewEmployeeProfile('${e.id}')">View Profile</button><button onclick="openEmployee('${e.id}')">Edit</button><button class="secondary" onclick="deactivateEmployee('${e.id}')">Deactivate</button></td></tr>`).join("");
}
function showAttendanceForm(){$("aDate").value=today();$("aIn").value="";$("aOut").value=""}
function upsertAttendance(id,date,inside,outside){
 let r=attendance.find(a=>a.id===id&&a.date===date);
 if(r){if(inside)r.in=inside;if(outside)r.out=outside}
 else attendance.push({id,date,in:inside||"",out:outside||""});
}
function checkIn(){
 let id=$("aEmployee").value,d=today(),t=new Date().toTimeString().slice(0,5);
 if(!id)return alert("Add an employee first.");
 let r=attendance.find(a=>a.id===id&&a.date===d);
 if(r?.in)return alert("This employee has already checked in today.");
 upsertAttendance(id,d,t,"");persist();log("Check-in: "+id);renderAll();alert("Check-in recorded: "+t);
}
function checkOut(){
 let id=$("aEmployee").value,d=today(),t=new Date().toTimeString().slice(0,5),r=attendance.find(a=>a.id===id&&a.date===d);
 if(!r?.in)return alert("No check-in record found today.");
 if(r.out)return alert("Check-out already recorded.");
 r.out=t;persist();log("Check-out: "+id);renderAll();alert("Check-out recorded: "+t);
}
function saveManualAttendance(){
 let id=$("aEmployee").value,d=$("aDate").value,i=$("aIn").value,o=$("aOut").value;
 if(!employee(id)||!d)return alert("Select an employee and date.");
 if(i&&o&&duration(i,o)<=0)return alert("Invalid check-out time.");
 upsertAttendance(id,d,i,o);persist();log("Manual attendance updated: "+id+" "+d);renderAll();
}
function renderAttendance(){
 $("attendanceTable").innerHTML=attendance.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(a=>{let e=employee(a.id);return `<tr><td>${esc(e?.name||a.id)}</td><td>${a.date}</td><td>${a.in||"—"}</td><td>${a.out||"—"}</td><td>${duration(a.in,a.out)} hrs</td><td>${badge(classification(e,a.in))}</td><td><button onclick="editAttendance('${a.id}','${a.date}')">Edit</button></td></tr>`}).join("");
}
function editAttendance(id,d){
 let a=attendance.find(x=>x.id===id&&x.date===d);if(!a)return;
 $("aEmployee").value=id;$("aDate").value=d;$("aIn").value=a.in;$("aOut").value=a.out;window.scrollTo(0,0);
}
function applyLeave(){
 let id=$("lEmployee").value,start=$("lStart").value,end=$("lEnd").value,type=$("lType").value,reason=$("lReason").value.trim();
 if(!employee(id)||!start||!end||end<start)return alert("Enter a valid employee and leave date range.");
 let days=0,cursor=new Date(start+"T12:00:00"),last=new Date(end+"T12:00:00");
 while(cursor<=last){if(workingDays.includes(cursor.getDay()))days++;cursor.setDate(cursor.getDate()+1)}
 if(days<1)return alert("Selected leave range has no scheduled working days.");
 leaves.push({id,type,start,end,days,reason,status:"Pending",created:new Date().toISOString()});
 persist();notify("Leave application submitted for "+employee(id).name);log("Leave application: "+id);$("leaveForm").classList.add("hidden");renderAll();
}
function decideLeave(index,decision){
 let l=leaves[index];if(!l)return;
 if(decision==="Approved"&&l.type==="Annual"){
  let e=employee(l.id);if(e&&e.leaveBalance<l.days)return alert("Insufficient annual leave balance.");
  if(e)e.leaveBalance-=l.days;
 }
 l.status=decision;persist();notify("Leave "+decision.toLowerCase()+": "+(employee(l.id)?.name||l.id));log("Leave "+decision+": "+l.id);renderAll();
}
function renderLeaves(){
 $("leaveTable").innerHTML=leaves.map((l,i)=>`<tr><td>${esc(employee(l.id)?.name||l.id)}</td><td>${esc(l.type)}</td><td>${l.start}</td><td>${l.end}</td><td>${l.days}</td><td>${esc(l.reason)}</td><td>${badge(l.status)}</td><td>${l.status==="Pending"?`<button onclick="decideLeave(${i},'Approved')">Approve</button><button class="danger" onclick="decideLeave(${i},'Rejected')">Reject</button>`:"—"}</td></tr>`).join("");
}
function payrollRows(month){
 let rows=employees.filter(e=>e.status==="Active").map(e=>{
  let days=attendance.filter(a=>a.id===e.id&&a.date.startsWith(month));
  let absent=days.filter(a=>!a.in).length;
  let late=days.filter(a=>["Late","Very Late","Critical Late"].includes(classification(e,a.in))).length;
  let adj=adjustments[e.id+"_"+month]||{bonus:0,overtime:0,rate:200,advance:0,other:0,tax:0};
  let deductionDays=absent+Math.floor(late/3)*.5;
  let base=Number(e.salary)||0,dayRate=base/(Number(settings.workingDays)||26);
  let deduction=Math.min(base,dayRate*deductionDays)+Number(adj.advance||0)+Number(adj.other||0)+Number(adj.tax||0);
  let overtime=Number(adj.overtime||0)*Number(adj.rate||0);
  let net=Math.max(0,base+Number(adj.bonus||0)+overtime-deduction);
  return {e,base,absent,late,overtime,bonus:Number(adj.bonus||0),advance:Number(adj.advance||0),deduction,net,adj};
 });return rows;
}
function calculatePayroll(){
 let m=$("payMonth").value||monthNow(),rows=payrollRows(m);
 $("payrollTable").innerHTML=rows.map(r=>`<tr><td>${esc(r.e.name)}</td><td>${money(r.base)}</td><td>${r.present||0}</td><td>${r.absent}</td><td>${r.paidLeaveCount||0}</td><td>${r.late}</td><td>${money(r.overtime)}</td><td>${money(r.bonus)}</td><td>${money(r.advance)}</td><td>${money(r.deduction)}</td><td>${money(r.net)}</td><td><button onclick="salarySlip('${r.e.id}','${m}')">Print</button></td></tr>`).join("");
 $("payrollTotals").textContent=`Month: ${m} · Total net payroll: ${money(rows.reduce((s,r)=>s+r.net,0))} · Total deductions: ${money(rows.reduce((s,r)=>s+r.deduction,0))}`;
}
function saveAdjustment(){
 let id=$("pEmployee").value,m=$("pMonth").value||monthNow();if(!id)return alert("Add an employee first.");
 adjustments[id+"_"+m]={bonus:Number($("pBonus").value)||0,overtime:Number($("pOvertime").value)||0,rate:Number($("pRate").value)||0,advance:Number($("pAdvance").value)||0,other:Number($("pOther").value)||0,tax:Number($("pTax").value)||0};
 persist();log("Payroll adjustment saved: "+id);calculatePayroll();renderDashboard();alert("Payroll adjustment saved.");
}
function salarySlip(id,m){
 let r=payrollRows(m).find(x=>x.e.id===id);if(!r)return;
 let w=window.open("","_blank");if(!w)return alert("Allow pop-ups to print salary slips.");
 w.document.write(`<html><head><title>Salary Slip</title><style>body{font:14px Arial;padding:35px;color:#222}h1{color:#164477}table{width:100%;border-collapse:collapse}td{padding:12px;border-bottom:1px solid #ddd}</style></head><body><h1>${esc(settings.company)}</h1><h2>Salary Slip</h2><p>${esc(r.e.name)} · ${esc(r.e.id)} · ${m}</p><table><tr><td>Basic Salary</td><td>${money(r.base)}</td></tr><tr><td>Bonus</td><td>${money(r.bonus)}</td></tr><tr><td>Overtime</td><td>${money(r.overtime)}</td></tr><tr><td>Absence days</td><td>${r.absent}</td></tr><tr><td>Late count</td><td>${r.late}</td></tr><tr><td>Total deductions</td><td>${money(r.deduction)}</td></tr><tr><td><b>Net Salary</b></td><td><b>${money(r.net)}</b></td></tr></table><script>window.print()<\/script></body></html>`);w.document.close();
}
function addShift(){
 let name=prompt("Shift name:");if(!name)return;
 let start=prompt("Start time (HH:MM)","09:00"),end=prompt("End time (HH:MM)","17:00"),grace=Number(prompt("Grace minutes","15"));
 if(!/^\d\d:\d\d$/.test(start)||!/^\d\d:\d\d$/.test(end)||timeMinutes(end)<=timeMinutes(start))return alert("Invalid shift times.");
 shifts.push({id:"SHIFT"+Date.now(),name,start,end,grace});persist();log("Added shift "+name);renderAll();
}
function renderShifts(){
 $("shiftTable").innerHTML=shifts.map((s,i)=>`<tr><td>${esc(s.name)}</td><td>${s.start}</td><td>${s.end}</td><td>${s.grace} min</td><td><button class="danger" onclick="deleteShift(${i})">Delete</button></td></tr>`).join("");
 $("workingDays").innerHTML=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((d,i)=>`<label><input style="width:auto" type="checkbox" value="${i}" ${workingDays.includes(i)?"checked":""}> ${d}</label>`).join("");
}
function deleteShift(i){if(shifts.length===1)return alert("At least one shift is required.");if(!confirm("Delete this shift?"))return;shifts.splice(i,1);persist();renderAll()}
function saveWorkingDays(){workingDays=[...$("workingDays").querySelectorAll("input:checked")].map(x=>Number(x.value));persist();log("Updated working days");alert("Working days saved.")}
function generateReport(){
 let start=$("rStart").value||monthNow()+"-01",end=$("rEnd").value||today(),id=$("rEmployee").value||"ALL";
 lastReport=attendance.filter(a=>a.date>=start&&a.date<=end&&(id==="ALL"||a.id===id)).map(a=>({id:a.id,name:employee(a.id)?.name||"",date:a.date,checkIn:a.in,checkOut:a.out,hours:duration(a.in,a.out),status:classification(employee(a.id),a.in)}));
 $("reportOutput").innerHTML=`<table><thead><tr><th>Employee</th><th>Date</th><th>In</th><th>Out</th><th>Hours</th><th>Status</th></tr></thead><tbody>${lastReport.map(r=>`<tr><td>${esc(r.name)}</td><td>${r.date}</td><td>${r.checkIn||"—"}</td><td>${r.checkOut||"—"}</td><td>${r.hours}</td><td>${badge(r.status)}</td></tr>`).join("")}</tbody></table>`;
}
function exportReport(){if(!lastReport.length)generateReport();downloadCSV(lastReport,"attendance-report.csv")}
function downloadCSV(rows,name){
 if(!rows.length)return alert("No records to export.");
 let keys=Object.keys(rows[0]),csv=[keys.join(","),...rows.map(r=>keys.map(k=>`"${String(r[k]??"").replaceAll('"','""')}"`).join(","))].join("\n");
 let a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));a.download=name;a.click();URL.revokeObjectURL(a.href);
}
function automationInfo(name){alert(name+" integration requires signing in and authorizing your account, then configuring the corresponding Zapier trigger/action. No live connection has been established yet.");}
function renderNotifications(){
 const rows=notifications.map(n=>{
  const stamp=n.created_at||n.date||"";
  const read=Boolean(n.read_at||n.read);
  const action=n.id&&!read?` <button class="secondary" onclick="HRPAYMarkNotificationRead(${Number(n.id)})">Mark read</button>`:"";
  return `<article class="notification-item"><div><b>${esc(n.message||"")}</b><small>${esc(stamp)} · ${read?"Read":"Unread"}</small></div>${action}</article>`;
 }).join("");
 $("notificationList").innerHTML=rows||"No notifications.";
}
function clearNotifications(){
 if(!confirm("Mark all visible notifications as read?"))return;
 if(window.HRPAYRequest){window.HRPAYRequest("/notifications/read-all",{method:"POST",body:"{}"}).then(()=>window.HRPAYLoadNotifications?.()).catch(e=>alert(e.message));}
 else {notifications=notifications.map(n=>({...n,read:true}));persist();renderNotifications()}
}
function addUser(){
 let name=prompt("User display name:");if(!name)return;
 let role=prompt("Role: Admin, HR or Employee","HR");if(!["Admin","HR","Employee"].includes(role))return alert("Choose Admin, HR or Employee.");
 users.push({name,role});persist();log("Added local user "+name);renderUsers();
}
function renderUsers(){$("userTable").innerHTML=users.map((u,i)=>`<tr><td>${esc(u.name)}</td><td>${esc(u.role)}</td><td>${u.role==="Admin"?"All local features":u.role==="HR"?"HR operations":"Employee records"}</td><td><button class="danger" onclick="deleteUser(${i})">Delete</button></td></tr>`).join("")}
function deleteUser(i){if(users[i]?.role==="Admin"&&users.filter(u=>u.role==="Admin").length===1)return alert("At least one administrator must remain.");if(confirm("Delete this user record?")){users.splice(i,1);persist();renderUsers()}}
function saveSettings(){
 settings={company:$("companyName").value||"My Company",currency:$("currency").value,workingDays:Number($("workingDaysCount").value)||26,defaultSalary:Number($("defaultSalary").value)||40000,late:$("lateThreshold").value,very:$("veryLateThreshold").value,critical:$("criticalThreshold").value,grace:Number($("graceMinutes").value)||0};
 persist();log("Updated company settings");renderAll();alert("Settings saved.");
}
function loadSettings(){
 $("companyName").value=settings.company;$("currency").value=settings.currency;$("workingDaysCount").value=settings.workingDays;$("defaultSalary").value=settings.defaultSalary;$("lateThreshold").value=settings.late;$("veryLateThreshold").value=settings.very;$("criticalThreshold").value=settings.critical;$("graceMinutes").value=settings.grace;
}
function backupData(){
 let data={employees,attendance,leaves,shifts,adjustments,users,notifications,activities,settings,workingDays};
 let a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));a.download="hr-system-backup.json";a.click();URL.revokeObjectURL(a.href);
}
function restoreData(event){
 let f=event.target.files[0];if(!f)return;
 let reader=new FileReader();reader.onload=()=>{try{let d=JSON.parse(reader.result);for(let k of ["employees","attendance","leaves","shifts","adjustments","users","notifications","activities","settings","workingDays"])if(d[k]!==undefined)window[k]=d[k];persist();location.reload()}catch{alert("Invalid backup file.")}};reader.readAsText(f);
}
function resetData(){if(!confirm("This will permanently clear this browser's HR system data. Download a backup first. Continue?"))return;for(let k of ["employees","attendance","leaves","shifts","adjustments","users","notifications","activities","settings","workingDays"])localStorage.removeItem("hr_"+k);location.reload()}
function renderActivity(){$("activityList").innerHTML=activities.map(a=>`<p>${esc(a.date)} · ${esc(a.action)}</p>`).join("")||"No activity recorded."}
function renderAll(){
 fillSelects();renderDashboard();renderEmployees();renderAttendance();renderLeaves();calculatePayroll();renderShifts();renderNotifications();renderUsers();renderActivity();
 $("integrationStatus").innerHTML="<p>Google Forms: Not connected</p><p>Google Sheets: Not connected</p><p>Zapier: Not connected</p>";
}
$("today").textContent=new Date().toLocaleDateString(undefined,{weekday:"short",year:"numeric",month:"short",day:"numeric"});
$("payMonth").value=monthNow();$("pMonth").value=monthNow();$("rStart").value=monthNow()+"-01";$("rEnd").value=today();
loadSettings();persist();renderAll();
if(location.hash&&$(location.hash.slice(1))?.classList.contains("page"))showSection(location.hash.slice(1));

/* HRPAY CENTRAL BACKEND CONNECTION */
(function () {
  "use strict";

  const HR_API = (window.HRPAY_API_BASE || ((location.hostname === "localhost" || location.hostname === "127.0.0.1") && location.port === "8158" ? "http://127.0.0.1:8160/api/v1" : location.origin + "/api/v1"));
  const HR_TOKEN_KEY = "hr_backend_session_token";
  let hrSyncTimer = null;
  let hrSyncBusy = false;
  let hrSyncPending = false;
  let hrConnected = false;

  let hrCurrentUser = null;

  async function hrEnsureLogin() {
    return "HRPAY_NO_LOGIN";
  }

  function authMessage(message, kind) {
    const box = document.getElementById("hrpayAuthMessage");
    if (!box) return;
    box.textContent = message;
    box.className = "auth-message" + (kind ? " " + kind : "");
  }

  async function hrLoginFromGate(event) {
    event?.preventDefault();
    const submit = document.getElementById("hrpayLoginSubmit");
    const username = document.getElementById("hrpayUsername")?.value.trim().toLowerCase();
    const password = document.getElementById("hrpayPassword")?.value || "";
    const bootstrap = document.getElementById("hrpayBootstrapToken")?.value.trim();
    if (!username || !password) return authMessage("Username and password are required.", "error");
    if (submit) { submit.disabled = true; submit.textContent = "Connecting…"; }
    authMessage("Authenticating securely with HRPAY backend…");
    try {
      let response = await fetch(HR_API + "/auth/login", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({username, password})
      });
      let result = await response.json().catch(() => ({}));
      if (response.status === 401 && bootstrap) {
        if (password.length < 12) throw new Error("First administrator password must contain at least 12 characters.");
        const setup = await fetch(HR_API + "/auth/setup", {
          method: "POST", headers: {"Content-Type":"application/json", "X-Bootstrap-Token":bootstrap},
          body: JSON.stringify({username, password})
        });
        const setupResult = await setup.json().catch(() => ({}));
        if (!setup.ok) throw new Error(setupResult.error || "Initial administrator setup failed");
        response = await fetch(HR_API + "/auth/login", {
          method: "POST", headers: {"Content-Type":"application/json"},
          body: JSON.stringify({username, password})
        });
        result = await response.json().catch(() => ({}));
      }
      if (!response.ok || !result.access_token) throw new Error(result.error || "Login failed. Check credentials or use the first-time setup token.");
      sessionStorage.setItem(HR_TOKEN_KEY, result.access_token);
      hrCurrentUser = result.user || null;
      authMessage("Signed in. Loading your authorized workspace…", "success");
      await hrConnect();
    } catch (error) {
      authMessage(error.message || "Unable to sign in.", "error");
    } finally {
      if (submit) { submit.disabled = false; submit.textContent = "Sign In Securely"; }
    }
  }

  document.getElementById("hrpayLoginForm")?.addEventListener("submit", hrLoginFromGate);

  async function hrRequest(path, options = {}) {
    const token = await hrEnsureLogin();

    const response = await fetch(HR_API + path, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token,
        ...(options.headers || {})
      }
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        sessionStorage.removeItem(HR_TOKEN_KEY);
        hrConnected = false;
        const gate = document.getElementById("hrpayAuthGate");
        if (gate) gate.style.display = "grid";
        authMessage("Your session expired. Please sign in again.", "error");
      }
      throw new Error(result.error || "Backend request failed: " + response.status);
    }
    return result;
  }

  function hrSnapshot() {
    return {
      employees,
      attendance,
      leaves: leaves.map(item => { const {_record_id, ...clean} = item; return clean; }),
      shifts,
      adjustments,
      users,
      notifications,
      activities,
      settings,
      workingDays
    };
  }

  function hrSetSnapshot(data) {
    if (!data || typeof data !== "object") return;

    if (Array.isArray(data.employees)) employees = data.employees;
    if (Array.isArray(data.attendance)) attendance = data.attendance;
    if (Array.isArray(data.leaves)) leaves = data.leaves;
    if (Array.isArray(data.shifts)) shifts = data.shifts;
    if (data.adjustments && typeof data.adjustments === "object") adjustments = data.adjustments;
    if (Array.isArray(data.users)) users = data.users;
    if (Array.isArray(data.notifications)) notifications = data.notifications;
    if (Array.isArray(data.activities)) activities = data.activities;
    if (data.settings && typeof data.settings === "object") settings = data.settings;
    if (Array.isArray(data.workingDays)) workingDays = data.workingDays;

    // Restore local cache from the authoritative backend snapshot.
    _hrOriginalPersist();
  }

  function hrStatus(message, ok) {
    const el = document.getElementById("integrationStatus");
    if (!el) return;
    el.innerHTML =
      '<p><b>HRPAY Backend:</b> ' + (ok ? "Connected" : "Not connected") + '</p>' +
      '<p><b>Central database:</b> ' + esc(message) + '</p>' +
      '<p><b>Google Forms:</b> Authorization pending</p>' +
      '<p><b>Google Sheets:</b> Authorization pending</p>' +
      '<p><b>Zapier:</b> Webhook configuration pending</p>';
  }

  function hrUnlockApplication() {
    const gate = document.getElementById("hrpayAuthGate");
    if (gate) gate.style.display = "none";
  }
  function hrShowGateError(message) {
    const gate = document.getElementById("hrpayAuthGate");
    if (gate) gate.style.display = "grid";
    authMessage("Secure connection could not be established: " + message + ". Sign in again after checking the backend.", "error");
  }

  const _hrOriginalPersist = persist;

  // Preserve existing local cache, then synchronize changes to central DB.
  persist = function () {
    _hrOriginalPersist();
    hrSyncPending = true;
    clearTimeout(hrSyncTimer);
    hrSyncTimer = setTimeout(hrPush, 700);
  };

  async function hrPush() {
    if (hrCurrentUser && hrCurrentUser.role === "Employee") { hrSyncPending = false; return; }
    if (!hrSyncPending || hrSyncBusy || !hrConnected) return;
    hrSyncBusy = true;
    hrSyncPending = false;

    try {
      await hrRequest("/snapshot", {
        method: "POST",
        body: JSON.stringify({ snapshot: hrSnapshot() })
      });
      await loadServerLeaves();
      hrStatus("All application modules synchronized", true);
      if (hrCurrentUser && ["Admin", "HR"].includes(hrCurrentUser.role)) loadPayrollStatus();
    } catch (error) {
      hrSyncPending = true;
      hrStatus(error.message, false);
      console.error("HRPAY sync error:", error);
    } finally {
      hrSyncBusy = false;
      if (hrSyncPending) {
        clearTimeout(hrSyncTimer);
        hrSyncTimer = setTimeout(hrPush, 1500);
      }
    }
  }

  async function hrConnect() {
    try {
      const healthUrl = HR_API.replace(/\/api\/v1$/, "/api/health");
      const health = await fetch(healthUrl).then(r => r.json());

      if (health.status !== "ok") {
        throw new Error("Backend health check failed");
      }

      const authResult = await hrRequest("/auth/me");
      hrCurrentUser = authResult.user;
      window.HRPAYCurrentUser = hrCurrentUser;

      if (hrCurrentUser.role === "Employee") {
        const employeeId = hrCurrentUser.employee_id;
        if (!employeeId) throw new Error("Employee login is not linked to an employee record");
        const own = await hrRequest("/employees/" + encodeURIComponent(employeeId));
        employees = own.employee ? [own.employee] : [];
        attendance = Array.isArray(own.attendance) ? own.attendance : [];
        leaves = Array.isArray(own.leaves) ? own.leaves : [];
        notifications = []; activities = []; users = []; adjustments = {};
        _hrOriginalPersist();
        hrConnected = true;
        hrStatus("Employee account connected — personal records loaded", true);
        applyEmployeeAccess();
        loadSettings();
        renderAll();
        await Promise.all([loadEmployeePayroll(), loadServerNotifications()]);
        document.getElementById("payMonth")?.addEventListener("change", loadEmployeePayroll);
        hrUnlockApplication();
        return;
      }

      const result = await hrRequest("/snapshot");
      if (result.snapshot) {
        // Existing backend data wins after first successful connection.
        hrSetSnapshot(result.snapshot);
      } else {
        // First connection: migrate the current browser data to backend.
        await hrRequest("/snapshot", {
          method: "POST",
          body: JSON.stringify({ snapshot: hrSnapshot() })
        });
      }

      hrConnected = true;
      hrStatus("Connected — central database active", true);

      // Re-render every module using the synchronized data.
      loadSettings();
      renderAll();
      hrStatus("All application modules synchronized", true);
      await Promise.all([loadAuthUsers(), loadServerLeaves(), loadServerNotifications(), loadServerAuditLogs(), loadPayrollStatus()]);
      document.getElementById("payMonth")?.addEventListener("change", () => { calculatePayroll(); loadPayrollStatus(); });
      hrUnlockApplication();

    } catch (error) {
      hrConnected = false;
      hrStatus(error.message, false);
      hrShowGateError(error.message);
      console.error("HRPAY backend connection:", error);
    }
  }

  async function loadEmployeePayroll() {
    if (!hrCurrentUser || hrCurrentUser.role !== "Employee") return;
    const month = document.getElementById("payMonth")?.value || new Date().toISOString().slice(0,7);
    try {
      const result = await hrRequest("/payroll?month=" + encodeURIComponent(month));
      const row = result.employees?.[0];
      const body = document.getElementById("payrollTable");
      if (body) body.innerHTML = row ? `<tr><td>${esc(row.employee_name)}</td><td>${money(row.basic_salary)}</td><td>${row.present_days}</td><td>${row.absent_days}</td><td>${row.paid_leave_days}</td><td>${row.late_count}</td><td>${money(row.overtime)}</td><td>${money(row.bonus)}</td><td>${money(row.advance_deduction || 0)}</td><td>${money(row.deduction)}</td><td>${money(row.net_salary)}</td><td><button onclick="HRPAYPrintEmployeePayslip('${esc(row.employee_id)}','${month}')">Print</button></td><td>${esc(row.payroll_status || "Calculated")}</td><td>${row.payroll_status === "Paid" ? "Paid" : "—"}</td></tr>` : '<tr><td colspan="14">No payroll record for this month.</td></tr>';
      const totals = document.getElementById("payrollTotals");
      if (totals) totals.textContent = `Your payroll · ${month} · Net salary: ${money(row?.net_salary || 0)} · Deductions: ${money(row?.deduction || 0)}`;
    } catch (error) { console.error("Employee payroll load failed", error); }
  }

  function applyEmployeeAccess() {
    if (!hrCurrentUser || hrCurrentUser.role !== "Employee") return;
    const allowed = new Set(["dashboard", "attendance", "leaves", "payroll", "notifications"]);
    document.querySelectorAll("#navigation a").forEach(a => {
      const id = (a.getAttribute("href") || "").slice(1);
      if (!allowed.has(id)) a.style.display = "none";
    });
    document.querySelectorAll(".page").forEach(page => {
      if (!allowed.has(page.id)) page.style.display = "none";
    });
    document.querySelectorAll("header .header-right button, #dashboard .quick button, #attendance .section button").forEach(button => button.style.display = "none");
    document.querySelectorAll("#attendance .formgrid label").forEach(label => {
      if (label.querySelector("#aEmployee, #aDate, #aIn, #aOut")) label.style.display = "none";
    });
    const manualSave = document.querySelector('#attendance button[onclick="saveManualAttendance()"]');
    if (manualSave) manualSave.style.display = "none";
    const adjustmentPanel = document.querySelector("#payroll .panel:nth-child(2)");
    if (adjustmentPanel) adjustmentPanel.style.display = "none";
    const finalizeButton = document.getElementById("finalizePayrollBtn"); if (finalizeButton) finalizeButton.style.display = "none";
    document.querySelectorAll('#leaves button').forEach(button => {
      if ((button.getAttribute("onclick") || "").includes("leaveForm")) button.style.display = "inline-flex";
    });
    const employeeSelects = ["aEmployee", "lEmployee", "pEmployee", "rEmployee"];
    employeeSelects.forEach(id => { const el=document.getElementById(id); if(el){el.value=hrCurrentUser.employee_id;el.disabled=true;} });
    const title = document.getElementById("pageTitle"); if (title) title.textContent = "My Employee Portal";
    const header = document.querySelector("header p"); if (header) header.textContent = "Personal attendance, leave and payroll";
  }

  const _baseRenderLeaves = window.renderLeaves;
  window.renderLeaves = function () {
    _baseRenderLeaves();
    if (hrCurrentUser && hrCurrentUser.role === "Employee") {
      document.querySelectorAll("#leaveTable button").forEach(button => button.remove());
    }
  };
  const _baseRenderAttendance = window.renderAttendance;
  window.renderAttendance = function () {
    _baseRenderAttendance();
    if (hrCurrentUser && hrCurrentUser.role === "Employee") {
      document.querySelectorAll("#attendanceTable button").forEach(button => button.remove());
    }
  };

  async function loadPayrollStatus() {
    if (!hrCurrentUser || !["Admin", "HR"].includes(hrCurrentUser.role)) return;
    const month = document.getElementById("payMonth")?.value || new Date().toISOString().slice(0,7);
    try {
      const result = await hrRequest("/payroll?month=" + encodeURIComponent(month));
      const body = document.getElementById("payrollTable");
      if (body) body.innerHTML = result.employees.map(item => `<tr><td>${esc(item.employee_name)}</td><td>${money(item.basic_salary)}</td><td>${item.present_days}</td><td>${item.absent_days}</td><td>${item.paid_leave_days}</td><td>${item.late_count}</td><td>${money(item.overtime)}</td><td>${money(item.bonus)}</td><td>${money(item.advance_deduction || 0)}</td><td>${money(item.deduction)}</td><td>${money(item.net_salary)}</td><td><button onclick="HRPAYPrintEmployeePayslip('${esc(item.employee_id)}','${month}')">Print</button></td><td>${esc(item.payroll_status || "Calculated")}</td><td>${item.payroll_status === "Finalized" && hrCurrentUser.role === "Admin" ? `<button onclick="HRPAYMarkPayrollPaid('${esc(item.employee_id)}','${month}')">Mark Paid</button>` : (item.payroll_status === "Paid" ? "Paid" : "—")}</td></tr>`).join("") || '<tr><td colspan="14">No payroll rows for this month.</td></tr>';
      const totals = document.getElementById("payrollTotals");
      if (totals) totals.textContent = `Month: ${month} · Status: ${result.status} · Total net payroll: ${money(result.total_net_payroll)} · Total deductions: ${money(result.total_deductions)}`;
      const finalize = document.getElementById("finalizePayrollBtn");
      if (finalize) finalize.style.display = hrCurrentUser.role === "Admin" && result.status !== "Finalized" ? "inline-flex" : "none";
    } catch (error) { console.error("Payroll status load failed", error); }
  }
  window.HRPAYFinalizePayroll = async function () {
    if (hrCurrentUser?.role !== "Admin") return alert("Only Admin can finalize payroll.");
    const month = document.getElementById("payMonth")?.value || new Date().toISOString().slice(0,7);
    if (!confirm("Finalize payroll for " + month + "? This records the approved payroll amounts.")) return;
    try { if (window.HRPAYSyncNow && !(await window.HRPAYSyncNow())) throw new Error("Latest HR changes could not be synchronized. Retry after connection recovers."); await hrRequest("/payroll/finalize", {method:"POST",body:JSON.stringify({month})}); alert("Payroll finalized for " + month); await loadPayrollStatus(); }
    catch (error) { alert(error.message); }
  };
  window.HRPAYMarkPayrollPaid = async function (employee_id, month) {
    const payment_reference = prompt("Payment reference (optional):") || "";
    try { await hrRequest("/payroll/mark-paid", {method:"POST",body:JSON.stringify({employee_id,month,payment_reference})}); await loadPayrollStatus(); }
    catch (error) { alert(error.message); }
  };
  window.HRPAYPrintEmployeePayslip = async function (employee_id, month) {
    try {
      const result = await hrRequest("/payroll?month=" + encodeURIComponent(month));
      const row = result.employees.find(x => x.employee_id === employee_id); if (!row) return alert("Payroll not found");
      const w=window.open("","_blank"); if(!w) return alert("Allow pop-ups to print payslip.");
      w.document.write(`<html><head><title>HRPAY Payslip ${month}</title><style>body{font:14px Arial;padding:35px;color:#222}h1{color:#164477}table{width:100%;border-collapse:collapse}td{padding:12px;border-bottom:1px solid #ddd}</style></head><body><h1>HRPAY</h1><h2>Salary Slip — ${month}</h2><p>${esc(row.employee_name)} · ${esc(row.employee_id)}</p><table><tr><td>Basic Salary</td><td>${money(row.basic_salary)}</td></tr><tr><td>Bonus</td><td>${money(row.bonus)}</td></tr><tr><td>Overtime</td><td>${money(row.overtime)}</td></tr><tr><td>Absent Days</td><td>${row.absent_days}</td></tr><tr><td>Late Count</td><td>${row.late_count}</td></tr><tr><td>Advance</td><td>${money(row.advance_deduction || 0)}</td></tr><tr><td>Other Deductions</td><td>${money(row.other_deductions || 0)}</td></tr><tr><td>Tax</td><td>${money(row.tax_deduction || 0)}</td></tr><tr><td>Total Deductions</td><td>${money(row.deduction)}</td></tr><tr><td><b>Net Salary</b></td><td><b>${money(row.net_salary)}</b></td></tr><tr><td>Status</td><td>${esc(row.payroll_status)}</td></tr></table><script>window.print()<\/script></body></html>`); w.document.close();
    } catch (error) { alert(error.message); }
  };

  window.HRPAYRequest = hrRequest;
  window.HRPAYRefreshEmployeePayroll = loadEmployeePayroll;
  window.HRPAYLogout = async function () {
    try { await hrRequest("/auth/logout", {method:"POST", body:"{}"}); } catch (_) {}
    sessionStorage.removeItem(HR_TOKEN_KEY); location.reload();
  };
  async function loadAuthUsers() {
    if (!hrCurrentUser || !["Admin", "HR"].includes(hrCurrentUser.role)) return;
    try {
      const rows = await hrRequest("/auth/users");
      const table = document.getElementById("userTable");
      if (!table) return;
      const addHR = document.querySelector('#users button[onclick="HRPAYCreateHRAccount()"]');
      if (addHR) addHR.style.display = hrCurrentUser.role === "Admin" ? "inline-flex" : "none";
      table.innerHTML = rows.map(u => {
        const canManage = u.role !== "Admin" && (hrCurrentUser.role === "Admin" || (hrCurrentUser.role === "HR" && u.role === "Employee"));
        const actions = canManage ? `<button onclick="HRPAYResetAccount('${esc(u.username)}')">Reset Password</button>${hrCurrentUser.role === "Admin" ? (u.is_active ? `<button class="danger" onclick="HRPAYDisableAccount('${esc(u.username)}')">Disable</button>` : `<button onclick="HRPAYEnableAccount('${esc(u.username)}')">Enable</button>`) : ""}` : "—";
        return `<tr><td>${esc(u.username)}</td><td>${esc(u.role)}</td><td>${u.employee_id ? esc(u.employee_id) : "HR access"}</td><td>${u.is_active ? "Active" : "Disabled"}</td><td>${actions}</td></tr>`;
      }).join("") || '<tr><td colspan="5">No accounts created.</td></tr>';
    } catch (error) { console.error("User directory load failed", error); }
  }
  async function loadServerLeaves() {
    if (!hrCurrentUser || !["Admin","HR"].includes(hrCurrentUser.role)) return;
    try {
      const rows = await hrRequest("/leaves");
      if (Array.isArray(rows)) { leaves = rows; _hrOriginalPersist(); renderLeaves(); }
    } catch (error) { console.error("Leave records load failed", error); }
  }

  async function loadServerNotifications() {
    if (!hrCurrentUser) return;
    try {
      const rows = await hrRequest("/notifications");
      notifications = rows.map(row => ({...row, date:row.created_at, read:Boolean(row.read_at)}));
      _hrOriginalPersist();
      const compose = document.getElementById("notificationCompose");
      if (compose) compose.classList.toggle("hidden", !["Admin","HR"].includes(hrCurrentUser.role));
      const recipient = document.getElementById("notificationEmployee");
      if (recipient && ["Admin","HR"].includes(hrCurrentUser.role)) {
        recipient.innerHTML = '<option value="ALL">All Active Employees</option>' + employees.filter(e=>e.status==="Active").map(e=>`<option value="${esc(e.id)}">${esc(e.id)} — ${esc(e.name)}</option>`).join("");
      }
      renderNotifications();
    } catch (error) { console.error("Notifications load failed", error); }
  }

  async function loadServerAuditLogs() {
    if (!hrCurrentUser || !["Admin","HR"].includes(hrCurrentUser.role)) return;
    try {
      const rows = await hrRequest("/audit-logs?limit=150");
      const target = document.getElementById("activityList");
      if (target) target.innerHTML = rows.map(row=>`<p><b>${esc(row.action)}</b> · ${esc(row.details||"")}<small>${esc(row.created_at)}</small></p>`).join("") || "No server audit events yet.";
    } catch (error) { console.error("Audit log load failed", error); }
  }

  window.HRPAYLoadLeaves = loadServerLeaves;
  window.decideLeave = async function(index, decision) {
    if (!hrCurrentUser || !["Admin","HR"].includes(hrCurrentUser.role)) return alert("Only HR/Admin can decide leave requests.");
    const item = leaves[index];
    if (!item || !item._record_id) return alert("Leave request is still synchronizing. Wait a moment and retry.");
    if (!confirm(decision + " this leave request for " + (employee(item.id)?.name || item.id) + "?")) return;
    try {
      await hrRequest("/leaves/" + encodeURIComponent(item._record_id) + "/decision", {method:"POST",body:JSON.stringify({status:decision})});
      const refreshed = await hrRequest("/snapshot");
      if (refreshed.snapshot) hrSetSnapshot(refreshed.snapshot);
      await loadServerLeaves(); renderAll(); await loadServerNotifications(); await loadServerAuditLogs();
    } catch(error) { alert(error.message); }
  };
  window.HRPAYLoadNotifications = loadServerNotifications;
  window.HRPAYRefreshAuditLogs = loadServerAuditLogs;
  window.HRPAYMarkNotificationRead = async function(id) {
    try { await hrRequest("/notifications/read",{method:"POST",body:JSON.stringify({id})}); await loadServerNotifications(); }
    catch(error) { alert(error.message); }
  };
  window.HRPAYSendNotification = async function() {
    if (!hrCurrentUser || !["Admin","HR"].includes(hrCurrentUser.role)) return alert("Only HR/Admin can send notifications.");
    const message=document.getElementById("notificationMessage")?.value.trim();
    const employee_id=document.getElementById("notificationEmployee")?.value||"ALL";
    if(!message)return alert("Enter a notification message.");
    try { const result=await hrRequest("/notifications",{method:"POST",body:JSON.stringify({employee_id,message})}); document.getElementById("notificationMessage").value=""; alert("Notification sent to "+result.recipients+" employee(s)."); await loadServerNotifications(); await loadServerAuditLogs(); }
    catch(error){alert(error.message);}
  };

  window.HRPAYResetAccount = async function (username) {
    if (!confirm("Reset password for " + username + "? Current sessions will be revoked.")) return;
    try { const result = await hrRequest("/auth/users/" + encodeURIComponent(username) + "/reset-password", {method:"POST",body:"{}"}); alert("New temporary password for " + username + ":\n" + result.temporary_password + "\nShare privately."); }
    catch (error) { alert(error.message); }
  };
  window.HRPAYEnableAccount = async function (username) {
    if (!confirm("Enable login for " + username + "?")) return;
    try { await hrRequest("/auth/users/" + encodeURIComponent(username) + "/enable", {method:"POST",body:"{}"}); await loadAuthUsers(); }
    catch (error) { alert(error.message); }
  };
  window.HRPAYDisableAccount = async function (username) {
    if (!confirm("Disable login for " + username + "? Existing sessions will be revoked.")) return;
    try { await hrRequest("/auth/users/" + encodeURIComponent(username) + "/disable", {method:"POST",body:"{}"}); await loadAuthUsers(); }
    catch (error) { alert(error.message); }
  };
  window.HRPAYCreateHRAccount = async function () {
    if (hrCurrentUser?.role !== "Admin") return alert("Only an administrator can create HR accounts.");
    const username = prompt("New HR username:"); if (!username) return;
    const password = prompt("Temporary password (minimum 12 characters):");
    if (!password || password.length < 12) return alert("Password must be at least 12 characters.");
    try { const result = await hrRequest("/auth/accounts", {method:"POST",body:JSON.stringify({username,password,role:"HR"})}); alert("HR account created: " + result.username); await loadAuthUsers(); }
    catch (error) { alert(error.message); }
  };
  window.HRPAYChangePassword = async function () {
    const current_password = prompt("Current password:"); if (!current_password) return;
    const new_password = prompt("New password (minimum 12 characters):");
    if (!new_password || new_password.length < 12) return alert("Password must be at least 12 characters.");
    try { await hrRequest("/auth/password", {method:"POST",body:JSON.stringify({current_password,new_password})}); sessionStorage.removeItem(HR_TOKEN_KEY); alert("Password changed. Please sign in again."); location.reload(); }
    catch (error) { alert(error.message); }
  };

  window.HRPAYCreateEmployeeAccount = async function (id) {
    const e = employees.find(x => x.id === id); if (!e) return alert("Employee not found");
    const username = prompt("Login username:", id.toLowerCase()); if (!username) return;
    const password = prompt("Temporary password (minimum 12 characters). Share privately and advise the employee to change it after login:");
    if (!password || password.length < 12) return alert("Password must be at least 12 characters.");
    try {
      if (window.HRPAYSyncNow && !(await window.HRPAYSyncNow())) throw new Error("Employee record has not synchronized to the backend yet. Retry in a moment.");
      const result = await hrRequest("/auth/accounts", {method:"POST", body:JSON.stringify({username, password, role:"Employee", employee_id:id})});
      alert("Employee login created. Username: " + result.username + "\nTemporary password: " + result.temporary_password + "\nShare it privately with the employee.");
    } catch (error) { alert(error.message); }
  };

  // Keep the connection indicator correct after normal UI refreshes.
  const _hrOriginalRenderAll = renderAll;
  renderAll = function () {
    _hrOriginalRenderAll();
    if (hrConnected) {
      hrStatus("Central database connected", true);
      if (hrCurrentUser && hrCurrentUser.role === "Employee") loadEmployeePayroll();
      else { loadAuthUsers(); loadPayrollStatus(); }
    }
  };


  // Expose a manual sync action for the dashboard console if needed.
  window.HRPAYSyncNow = async function () {
    if (hrCurrentUser && hrCurrentUser.role === "Employee") return true;
    hrSyncPending = true;
    clearTimeout(hrSyncTimer);
    await hrPush();
    for (let i=0; i<24 && (hrSyncBusy || hrSyncPending); i++) {
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return !hrSyncBusy && !hrSyncPending;
  };
  window.HRPAYRefreshPayrollStatus = loadPayrollStatus;

  window.addEventListener("online", () => {
    if (hrConnected) {
      hrSyncPending = true;
      hrPush();
    }
  });

  hrConnect();
})();


// HRPAY secure employee self-service actions (server-side role checks remain authoritative).
const _hrCheckIn = checkIn;
checkIn = function () {
  if (window.HRPAYCurrentUser?.role !== "Employee") return _hrCheckIn();
  const id = window.HRPAYCurrentUser.employee_id, d = today(), t = new Date().toTimeString().slice(0,5);
  window.HRPAYRequest("/attendance", {method:"POST", body:JSON.stringify({employee_id:id,date:d,check_in:t,status:"Present"})})
    .then(() => { alert("Check-in recorded: " + t); location.reload(); })
    .catch(e => alert(e.message));
};
const _hrCheckOut = checkOut;
checkOut = function () {
  if (window.HRPAYCurrentUser?.role !== "Employee") return _hrCheckOut();
  const id = window.HRPAYCurrentUser.employee_id, d = today(), t = new Date().toTimeString().slice(0,5);
  const row = attendance.find(a => a.id === id && a.date === d);
  if (!row?.in) return alert("No check-in found today.");
  window.HRPAYRequest("/attendance", {method:"POST", body:JSON.stringify({employee_id:id,date:d,check_in:row.in,check_out:t,status:"Present"})})
    .then(() => { alert("Check-out recorded: " + t); location.reload(); })
    .catch(e => alert(e.message));
};
const _hrApplyLeave = applyLeave;
applyLeave = function () {
  if (window.HRPAYCurrentUser?.role !== "Employee") return _hrApplyLeave();
  const id = window.HRPAYCurrentUser.employee_id;
  const start = $("lStart").value, end = $("lEnd").value, type = $("lType").value, reason = $("lReason").value.trim();
  if (!start || !end || end < start) return alert("Enter valid leave dates.");
  window.HRPAYRequest("/leaves", {method:"POST", body:JSON.stringify({employee_id:id,start,end,type,reason})})
    .then(() => { alert("Leave application submitted."); location.reload(); })
    .catch(e => alert(e.message));
};

// HRPAY: Individual Employee Profiles
function deactivateEmployee(id) {
    const e = employee(id);
    if (!e) return;
    if (!confirm("Deactivate " + e.name + "? Historical attendance, leaves and payroll will be preserved.")) return;
    e.status = "Inactive";
    persist();
    log("Deactivated employee: " + id);
    renderAll();
}

function viewEmployeeProfile(id) {
    const e = employee(id);
    if (!e) return alert("Employee record not found.");

    const attendanceRows = attendance
        .filter(a => a.id === id)
        .sort((a,b) => b.date.localeCompare(a.date));

    const leaveRows = leaves
        .filter(l => l.id === id)
        .sort((a,b) => b.start.localeCompare(a.start));

    const months = [...new Set([
        ...attendanceRows.map(a => a.date.slice(0,7)),
        ...Object.keys(adjustments)
            .filter(k => k.startsWith(id + "_"))
            .map(k => k.slice(id.length + 1))
    ])].sort().reverse();

    const payrollHistory = months.map(m => {
        const r = payrollRows(m).find(x => x.e.id === id);
        return r ? {month:m, ...r} : null;
    }).filter(Boolean);

    const present = attendanceRows.filter(a => a.in).length;
    const late = attendanceRows.filter(a =>
        ["Late","Very Late","Critical Late"].includes(classification(e,a.in))
    ).length;

    const overlay = document.createElement("div");
    overlay.id = "employeeProfileOverlay";
    overlay.style.cssText = `
        position:fixed;inset:0;z-index:99999;background:#06101eeF;
        overflow:auto;padding:20px;color:#edf4ff;font-family:Arial,sans-serif;
    `;

    overlay.innerHTML = `
      <div style="max-width:1100px;margin:20px auto;background:#10243d;
        border:1px solid #34506e;border-radius:14px;padding:22px">

        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div>
            <h2 style="margin:0 0 8px">${esc(e.name)}</h2>
            <p>${esc(e.id)} · ${esc(e.designation || "Employee")} · ${esc(e.department || "—")}</p>
          </div>
          <button onclick="document.getElementById('employeeProfileOverlay').remove()">Close Profile</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:22px 0">
          <div class="panel"><small>Monthly Salary</small><h2>${money(e.salary)}</h2></div>
          <div class="panel"><small>Present Records</small><h2>${present}</h2></div>
          <div class="panel"><small>Late Records</small><h2>${late}</h2></div>
          <div class="panel"><small>Leave Applications</small><h2>${leaveRows.length}</h2></div>
        </div>

        <h3>Personal Information</h3>
        <div class="tablewrap"><table>
          <tbody>
            <tr><td>Employee ID</td><td>${esc(e.id)}</td></tr>
            <tr><td>Full Name</td><td>${esc(e.name)}</td></tr>
            <tr><td>Phone</td><td>${esc(e.phone || "—")}</td></tr>
            <tr><td>Email</td><td>${esc(e.email || "—")}</td></tr>
            <tr><td>CNIC</td><td>${esc(e.cnic || "—")}</td></tr>
            <tr><td>Department</td><td>${esc(e.department || "—")}</td></tr>
            <tr><td>Designation</td><td>${esc(e.designation || "—")}</td></tr>
            <tr><td>Joining Date</td><td>${esc(e.joining || "—")}</td></tr>
            <tr><td>Employment Status</td><td>${esc(e.status)}</td></tr>
            <tr><td>Annual Leave Balance</td><td>${Number(e.leaveBalance || 0)} days</td></tr>
          </tbody>
        </table></div>

        <h3>Individual Attendance History</h3>
        <div class="tablewrap"><table>
          <thead><tr><th>Date</th><th>Check In</th><th>Check Out</th><th>Hours</th><th>Status</th></tr></thead>
          <tbody>
            ${attendanceRows.map(a => `
              <tr><td>${esc(a.date)}</td><td>${esc(a.in || "—")}</td>
              <td>${esc(a.out || "—")}</td><td>${duration(a.in,a.out)}</td>
              <td>${badge(classification(e,a.in))}</td></tr>
            `).join("") || '<tr><td colspan="5">No attendance records.</td></tr>'}
          </tbody>
        </table></div>

        <h3>Individual Leave History</h3>
        <div class="tablewrap"><table>
          <thead><tr><th>Type</th><th>From</th><th>To</th><th>Days</th><th>Status</th><th>Reason</th></tr></thead>
          <tbody>
            ${leaveRows.map(l => `
              <tr><td>${esc(l.type)}</td><td>${esc(l.start)}</td>
              <td>${esc(l.end)}</td><td>${Number(l.days || 0)}</td>
              <td>${badge(l.status)}</td><td>${esc(l.reason || "—")}</td></tr>
            `).join("") || '<tr><td colspan="6">No leave records.</td></tr>'}
          </tbody>
        </table></div>

        <h3>Individual Payroll History</h3>
        <div class="tablewrap"><table>
          <thead><tr><th>Month</th><th>Basic Salary</th><th>Absent</th><th>Late</th><th>Deduction</th><th>Net Salary</th></tr></thead>
          <tbody>
            ${payrollHistory.map(r => `
              <tr><td>${esc(r.month)}</td><td>${money(r.base)}</td>
              <td>${r.absent}</td><td>${r.late}</td>
              <td>${money(r.deduction)}</td><td>${money(r.net)}</td></tr>
            `).join("") || '<tr><td colspan="6">No payroll history available.</td></tr>'}
          </tbody>
        </table></div>

        <div class="quick">
          <button onclick="openEmployee('${esc(e.id)}');document.getElementById('employeeProfileOverlay')?.remove()">Edit Employee</button>
          <button onclick="exportEmployeeData('${esc(e.id)}')">Export Employee Data</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
}

function exportEmployeeData(id) {
    const e = employee(id);
    if (!e) return alert("Employee not found.");

    const data = {
        employee: e,
        attendance: attendance.filter(a => a.id === id),
        leaves: leaves.filter(l => l.id === id),
        payrollAdjustments: Object.fromEntries(
            Object.entries(adjustments).filter(([k]) => k.startsWith(id + "_"))
        )
    };

    const blob = new Blob([JSON.stringify(data,null,2)], {
        type:"application/json"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = id + "-employee-record.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
}
