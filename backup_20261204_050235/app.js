const employees=[
 {id:"EMP001",name:"Ali",salary:40000},
 {id:"EMP002",name:"Ahmed",salary:40000},
 {id:"EMP003",name:"Hamza",salary:40000},
 {id:"EMP004",name:"Usman",salary:40000},
 {id:"EMP005",name:"Bilal",salary:40000}
];
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
let records=JSON.parse(localStorage.getItem("attendanceRecords")||"null");
if(!records){
 const date=today();
 records=[
  {id:"EMP001",date,time:"08:55"},
  {id:"EMP002",date,time:"09:25"},
  {id:"EMP003",date,time:"09:45"},
  {id:"EMP004",date,time:"09:05"}
 ];
 localStorage.setItem("attendanceRecords",JSON.stringify(records));
}
function status(time){
 if(!time)return "Absent";
 const [h,m]=time.split(":").map(Number),mins=h*60+m;
 if(mins<540)return "Early Arrival";
 if(mins<=555)return "Grace Period";
 if(mins<=570)return "Late";
 if(mins<=600)return "Very Late";
 return "Critical Late";
}
function badge(s){
 let cls=s==="Absent"?"absent":s==="Late"||s==="Grace Period"?"late":s==="Very Late"||s==="Critical Late"?"very":"";
 return `<span class="badge ${cls}">${s}</span>`;
}
function render(){
 const date=today();
 document.getElementById("today").textContent=new Date().toLocaleDateString(undefined,{weekday:"short",year:"numeric",month:"short",day:"numeric"});
 const todayRecords=records.filter(r=>r.date===date);
 const present=todayRecords.length;
 const late=todayRecords.filter(r=>["Late","Very Late","Critical Late"].includes(status(r.time))).length;
 document.getElementById("totalEmployees").textContent=employees.length;
 document.getElementById("presentCount").textContent=present;
 document.getElementById("lateCount").textContent=late;
 document.getElementById("absentCount").textContent=employees.length-present;
 document.getElementById("attendanceTable").innerHTML=employees.map(e=>{
  const r=records.find(x=>x.id===e.id&&x.date===date);
  return `<tr><td>${e.name}</td><td>${e.id}</td><td>${date}</td><td>${r?r.time:"—"}</td><td>${badge(r?status(r.time):"Absent")}</td></tr>`;
 }).join("");
 document.getElementById("employeeCards").innerHTML=employees.map(e=>`<div class="employee"><b>${e.name}</b><span>${e.id} · Rs. ${e.salary.toLocaleString("en-PK")}/month</span></div>`).join("");
 document.getElementById("payrollTable").innerHTML=employees.map(e=>{
  const month=date.slice(0,7);
  const mine=records.filter(r=>r.id===e.id&&r.date.startsWith(month));
  const lateCount=mine.filter(r=>["Late","Very Late","Critical Late"].includes(status(r.time))).length;
  const absentDays=Math.max(0,new Date(date).getDate()-mine.length);
  const deduction=(e.salary/26)*(absentDays+Math.floor(lateCount/3)*.5);
  return `<tr><td>${e.name}</td><td>Rs. ${e.salary.toLocaleString("en-PK")}</td><td>${lateCount}</td><td>${absentDays}</td><td>Rs. ${Math.round(deduction).toLocaleString("en-PK")}</td><td>Rs. ${Math.round(e.salary-deduction).toLocaleString("en-PK")}</td></tr>`;
 }).join("");
 document.getElementById("employeeSelect").innerHTML=employees.map(e=>`<option value="${e.id}">${e.id} - ${e.name}</option>`).join("");
 document.getElementById("attendanceDate").value=date;
}
function showForm(){document.getElementById("attendanceForm").classList.toggle("hidden")}
function saveAttendance(){
 const id=document.getElementById("employeeSelect").value;
 const date=document.getElementById("attendanceDate").value;
 const time=document.getElementById("checkInTime").value;
 if(!employees.some(e=>e.id===id)||!date||!time){alert("Please enter valid attendance details.");return}
 const existing=records.findIndex(r=>r.id===id&&r.date===date);
 if(existing>=0)records[existing].time=time;
 else records.push({id,date,time});
 localStorage.setItem("attendanceRecords",JSON.stringify(records));
 document.getElementById("checkInTime").value="";
 render();
}
function exportCSV(){
 const rows=[["Employee ID","Employee","Date","Check In","Status"]];
 records.forEach(r=>{const e=employees.find(x=>x.id===r.id);if(e)rows.push([r.id,e.name,r.date,r.time,status(r.time)])});
 const csv=rows.map(row=>row.map(v=>`"${String(v).replaceAll('"','""')}"`).join(",")).join("\n");
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="attendance-report.csv";a.click();URL.revokeObjectURL(a.href);
}
render();
