const DEFAULT_EMPLOYEES = [
 {id:"EMP001",name:"Ali",department:"Administration",designation:"Employee",salary:40000},
 {id:"EMP002",name:"Ahmed",department:"Administration",designation:"Employee",salary:40000},
 {id:"EMP003",name:"Hamza",department:"Administration",designation:"Employee",salary:40000},
 {id:"EMP004",name:"Usman",department:"Administration",designation:"Employee",salary:40000},
 {id:"EMP005",name:"Bilal",department:"Administration",designation:"Employee",salary:40000}
];

const today = () => {
 const d = new Date();
 return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};

let employees = JSON.parse(localStorage.getItem("hrEmployees") || "null") || DEFAULT_EMPLOYEES;
let records = JSON.parse(localStorage.getItem("attendanceRecords") || "null");

if (!records) {
 const d = today();
 records = [
  {id:"EMP001",date:d,time:"08:55"},
  {id:"EMP002",date:d,time:"09:25"},
  {id:"EMP003",date:d,time:"09:45"},
  {id:"EMP004",date:d,time:"09:05"}
 ];
}

function saveData() {
 localStorage.setItem("hrEmployees", JSON.stringify(employees));
 localStorage.setItem("attendanceRecords", JSON.stringify(records));
}

function status(time) {
 if (!time) return "Absent";
 const [h,m] = time.split(":").map(Number);
 const mins = h*60+m;
 if (mins < 540) return "Early Arrival";
 if (mins <= 555) return "Grace Period";
 if (mins <= 570) return "Late";
 if (mins <= 600) return "Very Late";
 return "Critical Late";
}

function badge(s) {
 const cls = s==="Absent" ? "absent" :
  s==="Late" || s==="Grace Period" ? "late" :
  s==="Very Late" || s==="Critical Late" ? "very" : "";
 return `<span class="badge ${cls}">${s}</span>`;
}

function safe(v) {
 return String(v ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
 }[c]));
}

function render() {
 const date = today();
 const month = date.slice(0,7);
 document.getElementById("today").textContent =
  new Date().toLocaleDateString(undefined,{weekday:"short",year:"numeric",month:"short",day:"numeric"});

 const todays = records.filter(r=>r.date===date);
 const present = employees.filter(e=>todays.some(r=>r.id===e.id && r.time)).length;
 const late = todays.filter(r=>["Late","Very Late","Critical Late"].includes(status(r.time))).length;

 document.getElementById("totalEmployees").textContent = employees.length;
 document.getElementById("presentCount").textContent = present;
 document.getElementById("lateCount").textContent = late;
 document.getElementById("absentCount").textContent = Math.max(0,employees.length-present);

 document.getElementById("attendanceTable").innerHTML = employees.map(e=>{
  const r = records.find(x=>x.id===e.id && x.date===date);
  return `<tr>
   <td>${safe(e.name)}</td><td>${safe(e.id)}</td><td>${date}</td>
   <td>${r?.time || "—"}</td><td>${badge(r ? status(r.time) : "Absent")}</td>
  </tr>`;
 }).join("");

 document.getElementById("employeeCards").innerHTML = employees.map(e=>`
  <div class="employee">
   <b>${safe(e.name)}</b>
   <span>${safe(e.id)} · Rs. ${Number(e.salary).toLocaleString("en-PK")}/month</span>
   <p>${safe(e.department || "Department not set")} · ${safe(e.designation || "Employee")}</p>
   <div class="card-actions">
    <button onclick="editEmployee('${e.id}')">Edit</button>
    <button class="danger" onclick="deleteEmployee('${e.id}')">Delete</button>
   </div>
  </div>`).join("");

 document.getElementById("employeeSelect").innerHTML =
  employees.map(e=>`<option value="${safe(e.id)}">${safe(e.id)} - ${safe(e.name)}</option>`).join("");

 renderPayroll(month);
}

function renderPayroll(month) {
 const tbody = document.getElementById("payrollTable");
 tbody.innerHTML = employees.map(e=>{
  const mine = records.filter(r=>r.id===e.id && r.date.startsWith(month));
  const lateCount = mine.filter(r=>["Late","Very Late","Critical Late"].includes(status(r.time))).length;
  const absentDays = mine.filter(r=>!r.time).length;

  // 1 absence = 1 day; every 3 late arrivals = half day.
  const deductionDays = absentDays + Math.floor(lateCount/3)*0.5;
  const perDay = Number(e.salary)/26;
  const deduction = Math.min(Number(e.salary),perDay*deductionDays);
  const net = Math.max(0,Number(e.salary)-deduction);

  return `<tr>
   <td>${safe(e.name)}</td>
   <td>Rs. ${Number(e.salary).toLocaleString("en-PK")}</td>
   <td>${lateCount}</td><td>${absentDays}</td>
   <td>Rs. ${Math.round(deduction).toLocaleString("en-PK")}</td>
   <td>Rs. ${Math.round(net).toLocaleString("en-PK")}</td>
  </tr>`;
 }).join("");
}

function openEmployeeForm() {
 document.getElementById("employeeForm").classList.remove("hidden");
 document.getElementById("editEmployeeId").value = "";
 document.getElementById("empName").value = "";
 document.getElementById("empDepartment").value = "";
 document.getElementById("empDesignation").value = "";
 document.getElementById("empSalary").value = "40000";
 document.getElementById("empName").focus();
}

function closeEmployeeForm() {
 document.getElementById("employeeForm").classList.add("hidden");
}

function nextEmployeeId() {
 const nums = employees.map(e=>Number((e.id.match(/\d+/)||[0])[0]));
 return "EMP" + String(Math.max(0,...nums)+1).padStart(3,"0");
}

function saveEmployee() {
 const editId = document.getElementById("editEmployeeId").value;
 const name = document.getElementById("empName").value.trim();
 const department = document.getElementById("empDepartment").value.trim();
 const designation = document.getElementById("empDesignation").value.trim();
 const salary = Number(document.getElementById("empSalary").value);

 if (!name || !salary || salary<=0) {
  alert("Employee name and a valid monthly salary are required.");
  return;
 }

 if (editId) {
  const e = employees.find(x=>x.id===editId);
  if (!e) return;
  Object.assign(e,{name,department,designation,salary});
 } else {
  employees.push({id:nextEmployeeId(),name,department,designation,salary});
 }

 saveData();
 closeEmployeeForm();
 render();
 alert(editId ? "Employee updated successfully." : "Employee added successfully.");
}

function editEmployee(id) {
 const e = employees.find(x=>x.id===id);
 if (!e) return;
 document.getElementById("editEmployeeId").value = e.id;
 document.getElementById("empName").value = e.name;
 document.getElementById("empDepartment").value = e.department || "";
 document.getElementById("empDesignation").value = e.designation || "";
 document.getElementById("empSalary").value = e.salary;
 document.getElementById("employeeForm").classList.remove("hidden");
 document.getElementById("empName").focus();
}

function deleteEmployee(id) {
 const e = employees.find(x=>x.id===id);
 if (!e) return;
 if (!confirm(`Delete ${e.name} (${e.id})? Their attendance records will also be deleted.`)) return;
 employees = employees.filter(x=>x.id!==id);
 records = records.filter(r=>r.id!==id);
 saveData();
 render();
}

function showForm() {
 document.getElementById("attendanceForm").classList.toggle("hidden");
 document.getElementById("attendanceDate").value = today();
}

function saveAttendance() {
 const id = document.getElementById("employeeSelect").value;
 const date = document.getElementById("attendanceDate").value;
 const time = document.getElementById("checkInTime").value;

 if (!employees.some(e=>e.id===id) || !date || !time) {
  alert("Please select an employee and enter a valid date and check-in time.");
  return;
 }

 const index = records.findIndex(r=>r.id===id && r.date===date);
 if (index>=0) records[index].time = time;
 else records.push({id,date,time});

 saveData();
 document.getElementById("checkInTime").value = "";
 render();
 alert("Attendance saved. Existing same-day record was updated if present.");
}

function exportCSV() {
 const rows = [["Employee ID","Employee","Date","Check In","Status"]];
 records.forEach(r=>{
  const e = employees.find(x=>x.id===r.id);
  if (e) rows.push([r.id,e.name,r.date,r.time||"",status(r.time)]);
 });
 const csv = rows.map(row=>row.map(v=>`"${String(v).replaceAll('"','""')}"`).join(",")).join("\n");
 const a = document.createElement("a");
 a.href = URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
 a.download = "attendance-report.csv";
 a.click();
 URL.revokeObjectURL(a.href);
}

saveData();
render();
