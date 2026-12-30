
// ==================================================
// 段考成績登錄（獨立資料表，不影響週成績）
// ==================================================

// 段考清單與學生名冊排序共用比較器，避免每次比較都重新建立 Intl.Collator。
const TERM_EXAM_TEXT_COLLATOR = new Intl.Collator("zh-Hant");
const TERM_EXAM_NATURAL_COLLATOR = new Intl.Collator("zh-Hant", { numeric: true });

// 段考學年度與目前學生名冊的班級對應：供管理員登錄頁與教師查詢頁共用。
function getTermExamAvailableClasses(year) {
  return String(year).trim() === "114"
    ? ["國一班", "國二班"]
    : ["國一班", "國二班", "國三班"];
}

function getTermExamCurrentRosterClass(year, historicalClassName) {
  if (String(year).trim() === "114") {
    return ({ "國一班": "國二班", "國二班": "國三班" })[historicalClassName] || "";
  }
  return ["國一班", "國二班", "國三班"].includes(historicalClassName)
    ? historicalClassName
    : "";
}

let termExamSaveInProgress = false;
// 跨頁籤保留段考總覽資料；重新整理或寫入資料後才重新查詢。
let termExamRecordsCache = null;
let termExamDeleteInProgress = false;

function setTermExamDeleteUiLocked(root, locked) {
  if (!root) return;
  root.querySelectorAll("[data-term-edit], [data-term-delete]").forEach(button => {
    button.disabled = locked;
  });
}

function setTermExamSaveUiLocked(locked, statusText) {
  ["termAcademicYear", "termSemester", "termExamNumber", "termClass"].forEach(function (id) {
    const control = $(id);
    if (control) control.disabled = locked;
  });
  const roster = $("termExamRoster");
  if (roster) roster.querySelectorAll("input").forEach(input => { input.disabled = locked; });
  const saveButton = $("termSaveClassButton");
  if (saveButton) {
    saveButton.disabled = locked;
    saveButton.textContent = locked ? (statusText || "整班儲存中……") : "儲存整班成績";
  }
  const clearButton = $("termClearDraftButton");
  if (clearButton) clearButton.disabled = locked;
}

function matchesTermExamRecordFilters(record, studentName, filters) {
  const query = String(filters.name || "").trim().toLocaleLowerCase();
  const name = String(studentName || "").toLocaleLowerCase();
  return (!filters.year || String(record.year) === String(filters.year)) &&
    (!filters.semester || String(record.semester) === String(filters.semester)) &&
    (!filters.exam || String(record.exam) === String(filters.exam)) &&
    (!filters.className || String(record.className) === String(filters.className)) &&
    (!query || name.includes(query));
}


function getSortedTermExamRecords(records, studentsById, filters, sortKey, cache, sourceRecords = records) {
  const cacheKey = JSON.stringify([
    filters.year || "",
    filters.semester || "",
    filters.exam || "",
    filters.className || "",
    sortKey
  ]);
  if (cache.has(cacheKey)) return cache.get(cacheKey);

  const sorted = sourceRecords.filter(record => matchesTermExamRecordFilters({
    year: record.academic_year,
    semester: record.semester,
    exam: record.exam_number,
    className: record.class_name
  }, "", { ...filters, name: "" })).slice().sort((a, b) => {
    const av = a[sortKey], bv = b[sortKey];
    const an = av == null || av === "" ? null : Number(av);
    const bn = bv == null || bv === "" ? null : Number(bv);
    if (an === null && bn !== null) return 1;
    if (bn === null && an !== null) return -1;
    if (an !== null && bn !== null && an !== bn) {
      return sortKey === "class_rank" || sortKey === "school_rank" ? an - bn : bn - an;
    }
    return TERM_EXAM_TEXT_COLLATOR.compare(
      String(studentsById.get(String(a.student_id))?.full_name || ""),
      String(studentsById.get(String(b.student_id))?.full_name || "")
    );
  });

  // 僅保留最近使用的 8 組條件，避免篩選快取持續增長。
  if (cache.size >= 8) cache.delete(cache.keys().next().value);
  cache.set(cacheKey, sorted);
  return sorted;
}

async function renderTermExamEntry() {
  const pageSessionGeneration = appSessionGeneration;
  const pageSessionUserId = currentUser && currentUser.id;
  if (!pageSessionUserId) return;
  const content=$("adminContent"), subjects=["國文","英文","數學","歷史","地理","公民","自然"];
  const keys=["subject_chinese","subject_english","subject_math","subject_history","subject_geography","subject_civics","subject_natural"];
  const classes=["國一班","國二班","國三班"], draftKey="xiaoxiang-term-exam-entry-draft-v2", prefKey="xiaoxiang-term-exam-entry-selection-v2";
  let records=Array.isArray(termExamRecordsCache)?termExamRecordsCache:[];
  let recordsById=new Map();
  let recordsByStudentKey=new Map();
  let overviewStaticCache=null;
  const overviewSortedCache=new Map();
  const termStudentsByClass = new Map();
  studentsCache.forEach(function(student) {
    if (student.is_active === false) return;
    if (!termStudentsByClass.has(student.class_name)) {
      termStudentsByClass.set(student.class_name, []);
    }
    termStudentsByClass.get(student.class_name).push(student);
  });
  termStudentsByClass.forEach(function(students) {
    students.sort((a, b) =>
      TERM_EXAM_NATURAL_COLLATOR.compare(
        String(a.student_code || ""),
        String(b.student_code || "")
      )
    );
  });
  const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||"null")||d;}catch(_){return d;}};
  const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(_){}};
  const available=y=>getTermExamAvailableClasses(y);
  const rosterClass=(y,c)=>getTermExamCurrentRosterClass(y,c);
  const criteria=()=>({year:$("termAcademicYear").value.trim(),semester:$("termSemester").value,exam:$("termExamNumber").value,className:$("termClass").value});
  const termRecordKey=(year,semester,exam,studentId)=>JSON.stringify([String(year),String(semester),String(exam),String(studentId)]);
  const ready=c=>!!(c.year&&c.semester&&c.exam&&c.className), cid=c=>[c.year,c.semester,c.exam,c.className].join("|");
  const drafts=()=>read(draftKey,{});
  function saveDraft(row){
    const c=criteria();if(!ready(c))return;
    const all=drafts(),id=cid(c);all[id]=all[id]||{};const d={};
    keys.forEach((k,i)=>d[k]=row.querySelector('[data-term-score="'+i+'"]').value);
    d.class_rank=row.querySelector("[data-term-class-rank]").value;d.school_rank=row.querySelector("[data-term-school-rank]").value;
    all[id][row.dataset.termStudent]=d;write(draftKey,all);
    const active=document.activeElement;
    write(prefKey,{...c,studentId:row.dataset.termStudent,field:active?.dataset?.termScore??(active?.hasAttribute("data-term-class-rank")?"class_rank":active?.hasAttribute("data-term-school-rank")?"school_rank":"")});
    const status=$("termDraftStatus");if(status)status.textContent="輸入進度已自動暫存於此裝置";
  }
  function updateCompletionMark(row){
    const complete=keys.every((_,i)=>row.querySelector('[data-term-score="'+i+'"]').value.trim()!=="");
    const mark=row.querySelector(".term-completion-mark");
    if(!mark)return;
    mark.classList.toggle("is-complete",complete);
    mark.classList.toggle("is-incomplete",!complete);
    mark.textContent=complete?"✓":"●";
    mark.setAttribute("aria-label",complete?"七科成績完整":"尚有科目未輸入");
    mark.title=complete?"七科成績完整":"尚有科目未輸入";
  }
  function total(row){
    const v=keys.map((_,i)=>row.querySelector('[data-term-score="'+i+'"]').value.trim());
    const n=v.every(x=>x!=="")?v.reduce((a,x)=>a+Number(x),0):null;
    row.querySelector("[data-term-total]").textContent=n===null?"—":n.toFixed(2).replace(/\.00$/,"").replace(/(\.\d)0$/,"$1");
  }
  function renderRoster(extraStudentId){
    const c=criteria(),root=$("termExamRoster");
    if(!ready(c)){root.innerHTML="<div class='empty'>請先選擇學年度、學期、段考及班級，系統就會帶入整班學生。</div>";return;}
    const students=[...(termStudentsByClass.get(rosterClass(c.year,c.className)) || [])];
    // 從歷史總覽編輯已停用學生時，暫時將該學生加入本次名單，不改變一般整班名單。
    if(extraStudentId!=null&&!students.some(student=>String(student.id)===String(extraStudentId))){
      const historicalStudent=studentsCache.find(student=>String(student.id)===String(extraStudentId));
      if(historicalStudent)students.push(historicalStudent);
    }
    if(!students.length){root.innerHTML="<div class='empty'>目前班級沒有在學學生。</div>";return;}
    const classDraft=(drafts()[cid(c)]||{});
    const rows=students.map(st=>{
      const old=recordsByStudentKey.get(termRecordKey(c.year,c.semester,c.exam,st.id));
      const d=classDraft[String(st.id)]||{},v=k=>d[k]!==undefined&&d[k]!==""?d[k]:(old&&old[k]!=null?old[k]:"");
      const cells=keys.map((k,i)=>"<td><input data-term-score='"+i+"' type='number' min='0' max='100' step='0.01' inputmode='decimal' aria-label='"+subjects[i]+"成績' value='"+escapeHtml(v(k))+"'></td>").join("");
      const sum=keys.every(k=>v(k)!=="")?keys.reduce((n,k)=>n+Number(v(k)),0).toFixed(2).replace(/\.00$/,"").replace(/(\.\d)0$/,"$1"):"—";
      return "<tr data-term-student='"+escapeHtml(st.id)+"'><td class='term-student-name'><span class='term-student-name-text'>"+escapeHtml(st.full_name)+"</span><small>"+escapeHtml(st.student_code||"")+"</small>"+"<span class='term-completion-mark "+(keys.every(k=>v(k)!=="")?"is-complete' role='img' aria-label='七科成績完整' title='七科成績完整'>✓":"is-incomplete' role='img' aria-label='尚有科目未輸入' title='尚有科目未輸入'>●")+"</span>"+"</td>"+cells+
        "<td class='term-total-cell' data-term-total>"+sum+"</td><td><input data-term-class-rank type='number' min='1' step='1' value='"+escapeHtml(v("class_rank"))+"' aria-label='班排'></td>"+
        "<td><input data-term-school-rank type='number' min='1' step='1' value='"+escapeHtml(v("school_rank"))+"' aria-label='校排'></td></tr>";
    }).join("");
    root.innerHTML="<div class='term-roster-toolbar'><span>共 "+students.length+" 位學生；填寫完成後可一次儲存整班。</span><span id='termDraftStatus' class='term-draft-status'>"+(Object.keys(classDraft).length?"已還原上次未完成的輸入":"輸入時會自動暫存")+"</span></div>"+
      "<div class='table-wrap term-roster-wrap'><table class='term-bulk-table'><thead><tr><th>學生</th>"+subjects.map(x=>"<th>"+x+"</th>").join("")+"<th>總分</th><th>班排</th><th>校排</th></tr></thead><tbody>"+rows+"</tbody></table></div>"+
      "<div class='toolbar term-bulk-actions'><button class='btn btn-success' id='termSaveClassButton' type='button'>儲存整班成績</button><button class='btn btn-secondary' id='termClearDraftButton' type='button'>清除未儲存暫存</button></div>";
    root.querySelectorAll("tbody tr").forEach(row=>{
      row.querySelectorAll("input").forEach(input=>{
        if(input.matches("[data-term-score]")) updateScoreInputWarning(input, true);
        input.addEventListener("input",()=>{
          if(input.matches("[data-term-score]")) updateScoreInputWarning(input, true);
          total(row);updateCompletionMark(row);saveDraft(row);
        });
      });
      updateCompletionMark(row);
    });
    $("termSaveClassButton").addEventListener("click",saveClass);
    $("termClearDraftButton").addEventListener("click",()=>{if(!confirm("確定清除目前班級尚未儲存的暫存資料？已存入資料庫的成績不會受到影響。"))return;const current=criteria(),all=drafts();delete all[cid(current)];write(draftKey,all);write(prefKey,current);renderRoster();});
    setTermExamSaveUiLocked(termExamSaveInProgress||termExamDeleteInProgress,termExamDeleteInProgress?"段考刪除處理中……":undefined);
    const p=read(prefKey,{});if(p&&cid(p)===cid(c)&&p.studentId){
      const row=Array.from(root.querySelectorAll("tr[data-term-student]")).find(x=>x.dataset.termStudent===String(p.studentId));
      if(row){const sel=p.field==="class_rank"?"[data-term-class-rank]":p.field==="school_rank"?"[data-term-school-rank]":p.field!==""?'[data-term-score="'+p.field+'"]':null;const target=sel?row.querySelector(sel):null;if(target)target.focus({preventScroll:true});}
    }
  }
  async function saveClass(){
    if(termExamSaveInProgress||termExamDeleteInProgress)return;
    const c=criteria();if(!ready(c)){alert("請先完整選擇學年度、學期、段考及班級。");return;}
    const rosterRoot=$("termExamRoster"),recordsRoot=$("termExamRecords");
    const button=$("termSaveClassButton"),rows=Array.from(rosterRoot.querySelectorAll("tbody tr[data-term-student]")),payloads=[];
    let oldCount = 0;
    for(const row of rows){
      const vals=keys.map((_,i)=>row.querySelector('[data-term-score="'+i+'"]').value.trim()),cr=row.querySelector("[data-term-class-rank]").value.trim(),sr=row.querySelector("[data-term-school-rank]").value.trim();
      const has=vals.some(x=>x!==""),ranked=cr!==""||sr!=="";
      const studentId=row.dataset.termStudent,old=recordsByStudentKey.get(termRecordKey(c.year,c.semester,c.exam,studentId));
      // 已存在的學生資料也必須納入整班 upsert；七科空白代表清除舊值，而非保留舊成績。
      if(!has&&!ranked&&!old)continue;
      // 段考各科可分批登錄；空白科目代表尚未登錄，不阻擋其他已填科目儲存。
      for(let i=0;i<vals.length;i++)if(vals[i]!==""&&(!Number.isFinite(Number(vals[i]))||Number(vals[i])<0||Number(vals[i])>100)){alert(subjects[i]+"成績必須介於 0～100 分。");row.querySelector('[data-term-score="'+i+'"]').focus();return;}
      for(const [x,label] of [[cr,"班排"],[sr,"校排"]])if(x!==""&&(!Number.isInteger(Number(x))||Number(x)<1)){alert(label+"請輸入大於 0 的整數，或保持空白。");return;}
      if(old)oldCount++;
      // 本次畫面內容是唯一儲存依據：空白科目清為 NULL，只有七科齊全才計算總分。
      const mergedScores=vals.map(value=>value===""?null:Number(value));
      const mergedTotal=mergedScores.every(value=>value!==null)
        ? mergedScores.reduce((sum,value)=>sum+value,0)
        : null;
      payloads.push({academic_year:c.year,semester:c.semester,exam_number:Number(c.exam),class_name:c.className,student_id:studentId,
        subject_chinese:mergedScores[0],subject_english:mergedScores[1],subject_math:mergedScores[2],
        subject_history:mergedScores[3],subject_geography:mergedScores[4],subject_civics:mergedScores[5],
        subject_natural:mergedScores[6],total_score:mergedTotal,
        class_rank:cr===""?null:Number(cr),
        school_rank:sr===""?null:Number(sr),updated_at:new Date().toISOString()});
    }
    if(!payloads.length){alert("目前沒有可儲存的成績或排名。");return;}
    const sessionGeneration = appSessionGeneration;
    const sessionUserId = currentUser && currentUser.id;
    if (!sessionUserId) return;
    if(oldCount&&!confirm("本次將儲存 "+payloads.length+" 位學生，其中 "+oldCount+" 位已有段考資料，是否確認更新？"))return;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    termExamSaveInProgress=true;
    setTermExamSaveUiLocked(true);
    setTermExamDeleteUiLocked(recordsRoot,true);
    try{
      const result=await db.from("term_exam_scores").upsert(payloads,{onConflict:"academic_year,semester,exam_number,student_id"});if(result.error)throw result.error;
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
      const all=drafts();delete all[cid(c)];write(draftKey,all);
      // 只刷新發起儲存的頁面，避免切頁後更新另一個段考頁面。
      if(rosterRoot.isConnected&&$("termExamRoster")===rosterRoot&&recordsRoot.isConnected&&$("termExamRecords")===recordsRoot){
        try{
          const refreshed=await loadRecords(recordsRoot,true);
          if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
          if(refreshed&&rosterRoot.isConnected&&$("termExamRoster")===rosterRoot){
            renderRoster();
            showMessage("整班段考成績已儲存，共 "+payloads.length+" 位學生。","success",true);
          }
        }catch(refreshError){
          if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
          console.error("段考成績已儲存，但總覽重新載入失敗：",refreshError);
          showMessage("整班成績已成功儲存，但段考總覽更新失敗，請重新整理頁面確認。","success",true);
        }
      }
    }catch(error){
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
      alert("整班儲存失敗："+error.message+"。輸入暫存仍保留，可修正後再試。");
    }
    finally{
      termExamSaveInProgress=false;
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
      setTermExamSaveUiLocked(false);
      const currentRecordsRoot=$("termExamRecords");
      if(currentRecordsRoot?.isConnected)setTermExamDeleteUiLocked(currentRecordsRoot,false);
    }
  }
  function updateClasses(){const sel=$("termClass"),old=sel.value,list=available($("termAcademicYear").value);sel.innerHTML="<option value=''>請選擇班級</option>"+list.map(x=>"<option value='"+x+"'>"+x+"</option>").join("");sel.value=list.includes(old)?old:"";}
  function renderRecords(){
    const root=$("termExamRecords"),p={year:root.querySelector("#termFilterYear")?.value||"",semester:root.querySelector("#termFilterSemester")?.value||"",exam:root.querySelector("#termFilterExam")?.value||"",className:root.querySelector("#termFilterClass")?.value||"",subject:root.querySelector("#termFilterSubject")?.value||"total_score",name:root.querySelector("#termFilterStudentName")?.value||""};
    if(!overviewStaticCache){
      overviewStaticCache={
        years:[...new Set(records.map(x=>String(x.academic_year||"")))].filter(Boolean).sort((a,b)=>TERM_EXAM_NATURAL_COLLATOR.compare(b, a)),
        options:subjects.map((name,i)=>({key:keys[i],name})).concat([{key:"total_score",name:"總分"},{key:"class_rank",name:"班排名"},{key:"school_rank",name:"校排名"}]),
        studentsById:studentsByIdCache
      };
    }
    const years=overviewStaticCache.years,options=overviewStaticCache.options,studentsById=overviewStaticCache.studentsById;
    const chosen=options.find(x=>x.key===p.subject)||options[0];
    // 以考試／班級為單位補齊在學名冊；沒有任何成績紀錄的學生也必須顯示。
    const overviewRecords=records.slice();
    const groupMap=new Map();
    const groupKey=(year,semester,exam,className)=>JSON.stringify([String(year),String(semester),String(exam),String(className)]);
    records.forEach(record=>{
      const key=groupKey(record.academic_year,record.semester,record.exam_number,record.class_name);
      if(!groupMap.has(key))groupMap.set(key,{year:record.academic_year,semester:record.semester,exam:record.exam_number,className:record.class_name});
    });
    if(p.year&&p.semester&&p.exam&&p.className){
      const key=groupKey(p.year,p.semester,p.exam,p.className);
      if(!groupMap.has(key))groupMap.set(key,{year:p.year,semester:p.semester,exam:p.exam,className:p.className});
    }
    groupMap.forEach(group=>{
      const currentRoster=termStudentsByClass.get(rosterClass(group.year,group.className))||[];
      currentRoster.forEach(student=>{
        const exists=records.some(record=>groupKey(record.academic_year,record.semester,record.exam_number,record.class_name)===groupKey(group.year,group.semester,group.exam,group.className)&&String(record.student_id)===String(student.id));
        if(!exists)overviewRecords.push({
          id:null,academic_year:group.year,semester:group.semester,exam_number:group.exam,
          class_name:group.className,student_id:student.id,
          subject_chinese:null,subject_english:null,subject_math:null,subject_history:null,
          subject_geography:null,subject_civics:null,subject_natural:null,total_score:null,
          class_rank:null,school_rank:null
        });
      });
    });
    const sorted=getSortedTermExamRecords(records,studentsById,p,chosen.key,overviewSortedCache,overviewRecords);
    const filtered=sorted;
    const rows=sorted.map(r=>{const st=studentsById.get(String(r.student_id)),completeTotal=keys.every(key=>r[key]!=null),v=chosen.key==="total_score"&&!completeTotal?null:r[chosen.key],score=chosen.key!=="class_rank"&&chosen.key!=="school_rank",locked=termExamSaveInProgress||termExamDeleteInProgress,actions=r.id==null?"—":"<div class='action-buttons'><button class='btn btn-small' data-term-edit='"+escapeHtml(r.id)+"'"+(locked?" disabled":"")+">修改</button><button class='btn btn-danger btn-small' data-term-delete='"+escapeHtml(r.id)+"'"+(locked?" disabled":"")+">刪除</button></div>";return "<tr data-term-record data-term-year='"+escapeHtml(r.academic_year)+"' data-term-semester='"+escapeHtml(r.semester)+"' data-term-exam='"+escapeHtml(r.exam_number)+"' data-term-class='"+escapeHtml(r.class_name)+"' data-term-student-name='"+escapeHtml(st?.full_name||"")+"'><td>"+escapeHtml(r.academic_year+" ("+(r.semester==="上學期"?"上":"下")+") "+(["","第一次","第二次","第三次"][Number(r.exam_number)]||""))+"</td><td>"+escapeHtml(r.class_name)+"</td><td>"+escapeHtml(st?.full_name||"學生資料不存在")+"</td><td>"+(v==null?"—":score&&Number(v)<60?"<span class='low-score'>"+escapeHtml(v)+"</span>":escapeHtml(v))+"</td><td class='action-cell'>"+actions+"</td></tr>";}).join("");
    root.innerHTML="<div class='form-grid term-exam-overview-filters' style='row-gap:8px;column-gap:12px;margin-bottom:14px'><div class='field'><label>學年度</label><select id='termFilterYear'><option value=''>全部學年度</option>"+years.map(y=>"<option>"+escapeHtml(y)+"</option>").join("")+"</select></div><div class='field'><label>上下學期</label><select id='termFilterSemester'><option value=''>全部學期</option><option>上學期</option><option>下學期</option></select></div><div class='field'><label>段考</label><select id='termFilterExam'><option value=''>全部段考</option><option value='1'>第一次</option><option value='2'>第二次</option><option value='3'>第三次</option></select></div><div class='field'><label>班級</label><select id='termFilterClass'><option value=''>全部班級</option>"+classes.map(x=>"<option>"+x+"</option>").join("")+"</select></div><div class='field'><label>科目</label><select id='termFilterSubject'>"+options.map(x=>"<option value='"+x.key+"'>"+x.name+"</option>").join("")+"</select></div><div class='field'><label>學生姓名</label><input id='termFilterStudentName' placeholder='輸入學生姓名搜尋'></div></div>"+
      (filtered.length?"<div class='table-wrap'><table class='term-exam-overview-table'><thead><tr><th>考試</th><th>班級</th><th>學生</th><th>"+chosen.name+"</th><th>操作</th></tr></thead><tbody>"+rows+"</tbody></table></div><div id='termFilterNoMatches' class='empty' hidden>目前搜尋條件沒有符合的段考成績。</div>":"<div class='empty'>"+(records.length?"目前篩選條件沒有符合的段考成績。":"目前尚無段考成績。")+"</div>");
    for(const id of ["termFilterYear","termFilterSemester","termFilterExam","termFilterClass","termFilterSubject"]){const el=root.querySelector("#"+id);const map={"termFilterYear":"year","termFilterSemester":"semester","termFilterExam":"exam","termFilterClass":"className","termFilterSubject":"subject"};el.value=p[map[id]]||"";if(id==="termFilterSubject")el.value=chosen.key;el.addEventListener("change",renderRecords);}
    const nameInput=root.querySelector("#termFilterStudentName");
    nameInput.value=p.name;
    const filterNameRows=()=>{let visible=0;root.querySelectorAll("[data-term-record]").forEach(row=>{const matches=matchesTermExamRecordFilters({year:row.dataset.termYear,semester:row.dataset.termSemester,exam:row.dataset.termExam,className:row.dataset.termClass},row.dataset.termStudentName,{...p,name:nameInput.value});row.hidden=!matches;if(matches)visible++;});const empty=root.querySelector("#termFilterNoMatches");if(empty)empty.hidden=visible>0;};
    nameInput.addEventListener("input",filterNameRows);
    filterNameRows();
  }
  async function loadRecords(expectedRoot,forceReload){
    const sessionGeneration = appSessionGeneration;
    const sessionUserId = currentUser && currentUser.id;
    if (!sessionUserId) return false;
    if(!forceReload&&Array.isArray(termExamRecordsCache)){records=termExamRecordsCache;}
    else{
      const res=await db.from("term_exam_scores").select("id, academic_year, semester, exam_number, class_name, student_id, subject_chinese, subject_english, subject_math, subject_history, subject_geography, subject_civics, subject_natural, total_score, class_rank, school_rank").order("academic_year",{ascending:false}).order("semester").order("exam_number").order("class_name").order("student_id");
      if(res.error)throw res.error;
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return false;
      if(expectedRoot&&(!expectedRoot.isConnected||$("termExamRecords")!==expectedRoot))return false;
      records=res.data||[];
      termExamRecordsCache=records;
    }
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return false;
    if(expectedRoot&&(!expectedRoot.isConnected||$("termExamRecords")!==expectedRoot))return false;
    overviewSortedCache.clear();recordsById=new Map(records.map(record=>[String(record.id),record]));recordsByStudentKey=new Map();records.forEach(record=>recordsByStudentKey.set(termRecordKey(record.academic_year,record.semester,record.exam_number,record.student_id),record));overviewStaticCache=null;renderRecords();return true;}
  const saved=read(prefKey,{});
  content.innerHTML="<h2 class='section-title'>段考成績登錄</h2><div class='panel term-exam-form'><div class='form-grid'>"+
    "<div class='field'><label for='termAcademicYear'>學年度（手動輸入）</label><input id='termAcademicYear' maxlength='20' placeholder='例如：115' value='"+escapeHtml(saved.year||"")+"'></div>"+
    "<div class='field'><label for='termSemester'>學期</label><select id='termSemester'><option value=''>請選擇學期</option><option value='上學期'>上學期</option><option value='下學期'>下學期</option></select></div>"+
    "<div class='field'><label for='termExamNumber'>段考</label><select id='termExamNumber'><option value=''>請選擇段考</option><option value='1'>第一次段考</option><option value='2'>第二次段考</option><option value='3'>第三次段考</option></select></div>"+
    "<div class='field'><label for='termClass'>班級</label><select id='termClass'><option value=''>請選擇班級</option>"+available(saved.year||"").map(x=>"<option value='"+x+"'>"+x+"</option>").join("")+"</select></div></div></div>"+
    "<div id='termExamRoster'><div class='empty'>請先選擇學年度、學期、段考及班級。</div></div><div class='panel'><div style='display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap'><h3 id='termExamOverviewTitle' style='margin:0'>段考成績總覽</h3><button class='btn btn-secondary btn-small' type='button' id='termExamRefreshButton'>重新整理</button></div><div id='termExamRecords'>資料載入中……</div></div>";
  $("termSemester").value=saved.semester||"";$("termExamNumber").value=saved.exam||"";$("termClass").value=available(saved.year||"").includes(saved.className)?saved.className:"";
  for(const id of ["termAcademicYear","termSemester","termExamNumber","termClass"]){$(id).addEventListener(id==="termAcademicYear"?"input":"change",()=>{if(id==="termAcademicYear")updateClasses();write(prefKey,criteria());renderRoster();});}
  try{
    const initialRecordsRoot = $("termExamRecords");
    await loadRecords(initialRecordsRoot, false);
    if (!isCurrentAppSession(pageSessionGeneration, pageSessionUserId)) return;
    if (!content.isConnected || !initialRecordsRoot || !initialRecordsRoot.isConnected || $("termExamRecords") !== initialRecordsRoot) return;
    renderRoster();
    $("termExamRefreshButton").addEventListener("click", async () => {
      const button = $("termExamRefreshButton");
      const sessionGeneration = appSessionGeneration;
      const sessionUserId = currentUser && currentUser.id;
      if (!sessionUserId) return;
      const restoreButtonState = beginButtonLoadingState(button, "重新整理中…", "重新整理");
      try {
        await loadRecords($("termExamRecords"), true);
        if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
      }
      catch (error) {
        if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
        showMessage("段考成績重新整理失敗：" + error.message, "error", true);
      }
      finally {
        if (isCurrentAppSession(sessionGeneration, sessionUserId)) restoreButtonState();
      }
    });
    $("termExamRecords").addEventListener("click", async e => {
      const edit = e.target.closest("[data-term-edit]");
      if (edit) {
        if (termExamSaveInProgress||termExamDeleteInProgress) return;
        const rec = recordsById.get(edit.dataset.termEdit);
        if (!rec) return;
        $("termAcademicYear").value = rec.academic_year || "";
        updateClasses();
        $("termSemester").value = rec.semester || "";
        $("termExamNumber").value = String(rec.exam_number || "");
        $("termClass").value = rec.class_name || "";
        write(prefKey, criteria());
        renderRoster(rec.student_id);
        const row = Array.from($("termExamRoster").querySelectorAll("tr[data-term-student]"))
          .find(x => x.dataset.termStudent === String(rec.student_id));
        if (!row) {
          alert("找不到這筆段考成績所屬的學生資料，無法載入修改畫面。");
          return;
        }
        if (row) {
          keys.forEach((key, index) => {
            row.querySelector('[data-term-score="' + index + '"]').value =
              rec[key] == null ? "" : rec[key];
          });
          row.querySelector("[data-term-class-rank]").value =
            rec.class_rank == null ? "" : rec.class_rank;
          row.querySelector("[data-term-school-rank]").value =
            rec.school_rank == null ? "" : rec.school_rank;
          total(row);
          saveDraft(row);
          row.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return;
      }

      const del = e.target.closest("[data-term-delete]");
      if (!del || del.disabled || termExamDeleteInProgress || termExamSaveInProgress) return;
      const rec = recordsById.get(del.dataset.termDelete);
      const sessionGeneration = appSessionGeneration;
      const sessionUserId = currentUser && currentUser.id;
      if (!rec || !sessionUserId || !confirm("確定刪除這筆段考成績嗎？")) return;
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;

      const recordsRoot = $("termExamRecords");
      const rosterRoot = $("termExamRoster");
      termExamDeleteInProgress = true;
      setTermExamDeleteUiLocked(recordsRoot, true);
      setTermExamSaveUiLocked(true,"段考刪除處理中……");
      try {
        const result = await db.from("term_exam_scores").delete().eq("id", rec.id);
        if (result.error) throw result.error;
        if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
        // 只刷新發起刪除操作的頁面，避免切頁後更新已卸載或新建立的畫面。
        if (recordsRoot.isConnected && $("termExamRecords") === recordsRoot) {
          const refreshed=await loadRecords(recordsRoot);
          if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
          if (refreshed&&rosterRoot.isConnected && $("termExamRoster") === rosterRoot) renderRoster();
          if (refreshed) showMessage("段考成績已刪除。", "success", true);
        }
      } catch (error) {
        if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
        console.error("刪除段考成績失敗：", error);
        alert("刪除段考成績失敗：" + (error?.message || "請稍後再試。"));
      } finally {
        termExamDeleteInProgress = false;
        if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
        setTermExamSaveUiLocked(false);
        const currentRecordsRoot=$("termExamRecords");
        if(currentRecordsRoot?.isConnected)setTermExamDeleteUiLocked(currentRecordsRoot,false);
      }
    });
  }catch(error){
    const currentRecordsRoot = $("termExamRecords");
    if (currentRecordsRoot && currentRecordsRoot.isConnected && content.isConnected) {
      currentRecordsRoot.innerHTML = "<div class='system-message error' style='display:block'>讀取段考成績失敗："+escapeHtml(error.message)+"</div>";
    }
  }
}
