import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

const cfg = window.BCS_CONFIG || {};
if (!cfg.supabaseUrl || !cfg.supabasePublishableKey) throw new Error("Supabase site configuration is missing.");
const supabase = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
let session = null;
let profile = null;
let servicesCache = [];
let staffTab = "overview";
let staffClients = [];
let staffProjects = [];
let toastTimer;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}
function slugify(value) {
  return String(value || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function showToast(message, isError = false) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
function formatMoney(amount, currency = "UGX") {
  const number = Number(amount || 0);
  return new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "UGX", maximumFractionDigits: 0 }).format(number);
}
function initials(name) {
  return String(name || "B").trim().split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase();
}
function setBusy(button, busy, label) {
  if (!button) return;
  button.disabled = busy;
  if (busy) {
    button.dataset.originalLabel = button.textContent;
    button.textContent = label || "Please wait…";
  } else if (button.dataset.originalLabel) {
    button.textContent = button.dataset.originalLabel;
    delete button.dataset.originalLabel;
  }
}
function safeError(error, fallback) {
  const msg = error?.message || fallback || "Something went wrong. Please try again.";
  if (/duplicate key|already exists/i.test(msg)) return "That item already exists. Try a different name or email.";
  if (/row-level security/i.test(msg)) return "Your account does not have permission to do that.";
  return msg;
}
function staffMode() {
  return !!profile && ["staff", "admin", "owner", "designer", "developer", "finance"].includes(profile.role);
}
async function audit(action, entity, entityId = null) {
  if (!session || !staffMode()) return;
  const { error } = await supabase.from("activity_logs").insert({
    actor_id: session.user.id, action, entity, entity_id: entityId
  });
  if (error) console.warn("Activity log could not be written:", error.message);
}
async function uploadCatalogCover(input) {
  const file = input.files?.[0];
  if (!file) return;
  const form = input.closest("form");
  if (!session || !staffMode() || !form) return showToast("Staff access is required to upload media.", true);
  if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
    input.value = ""; return showToast("Use a JPG, PNG, WebP or AVIF image.", true);
  }
  if (file.size > 10 * 1024 * 1024) {
    input.value = ""; return showToast("Images must be 10 MB or smaller.", true);
  }
  const safeName = file.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-90) || "image";
  const path = form.dataset.recordForm + "/" + Date.now() + "-" + crypto.randomUUID() + "-" + safeName;
  input.disabled = true;
  try {
    const { error } = await supabase.storage.from("bana-studio-assets").upload(path, file, {
      cacheControl: "3600", upsert: false, contentType: file.type
    });
    if (error) throw error;
    const { data } = supabase.storage.from("bana-studio-assets").getPublicUrl(path);
    if (form.elements.cover_image_url) form.elements.cover_image_url.value = data.publicUrl;
    showToast("Image uploaded. Save the record to publish it.");
  } catch (error) {
    showToast(safeError(error, "Image upload failed."), true);
  } finally {
    input.disabled = false;
    input.value = "";
  }
}
function openAuth(mode = "login") {
  setAuthMode(mode);
  $("#auth-modal").hidden = false;
  setTimeout(() => $("input", $("#auth-form")).find(input => !input.closest("label")?.hidden)?.focus(), 40);
}
function closeAuth() { $("#auth-modal").hidden = true; }
function setAuthMode(mode) {
  const register = mode === "register";
  const reset = mode === "reset";
  const recovery = mode === "recovery";
  $("#auth-title").innerHTML = register ? "Create your <em>space.</em>" : reset ? "Reset your <em>password.</em>" : recovery ? "Choose a new <em>password.</em>" : "Welcome <em>back.</em>";
  $("#auth-description").textContent = register
    ? "Create an account to request projects and follow progress."
    : reset ? "We'll send a password reset link to your email address."
    : recovery ? "Choose a new password for your Bana Creative Studio account."
    : "Sign in to view your projects and messages.";
  $("#auth-name-wrap").hidden = !register;
  $("#auth-email-wrap").hidden = recovery;
  $("#auth-password-wrap").hidden = reset;
  $("#auth-confirm-wrap").hidden = !(register || recovery);
  const password = $('[name="password"]', $("#auth-form"));
  const confirmation = $('[name="password_confirm"]', $("#auth-form"));
  const email = $('[name="email"]', $("#auth-form"));
  email.required = !recovery;
  password.required = !reset;
  confirmation.required = register || recovery;
  password.autocomplete = register || recovery ? "new-password" : "current-password";
  $("#auth-submit").innerHTML = register ? "Create account <span>↗</span>" : reset ? "Send reset link <span>↗</span>" : recovery ? "Save new password <span>↗</span>" : "Sign in <span>↗</span>";
  $("#auth-switch").hidden = recovery;
  $("#auth-switch").textContent = register ? "Already have an account? Sign in" : "Create an account";
  $("#auth-reset").hidden = reset || register || recovery;
  $("#auth-form").dataset.mode = mode;
}
function populateServiceSelects() {
  const options = '<option value="">Choose a service</option>' + servicesCache.map(service =>
    '<option value="' + escapeHtml(service.title) + '">' + escapeHtml(service.title) + '</option>'
  ).join("");
  ["#contact-service", "#client-service"].forEach(selector => {
    const select = $(selector);
    if (select) select.innerHTML = options;
  });
}
function renderServices(rows) {
  const icons = ["✳", "↗", "◉", "⌘", "▧", "✦"];
  $("#services-grid").innerHTML = rows.length ? rows.map((item, index) =>
    '<article class="service-card"><div class="service-icon">' + icons[index % icons.length] + '</div><h3>' + escapeHtml(item.title) + '</h3><p>' + escapeHtml(item.description) + '</p><div class="service-bottom"><span>' + escapeHtml(item.price_label || "Request a quote") + '</span><span>↗</span></div></article>'
  ).join("") : '<div class="loading-card">Services are being updated. Contact us to discuss your brief.</div>';
}
function renderPortfolio(rows) {
  const grid = $("#portfolio-grid");
  if (!rows.length) {
    grid.innerHTML = '<div class="empty-work"><span>✳</span><h3>Your next big thing<br>could live here.</h3><p>We are preparing the studio portfolio. Tell us what you are building.</p><a href="#contact" class="text-link">Start a conversation ↗</a></div>';
    return;
  }
  grid.innerHTML = rows.map((item, index) => {
    const visual = item.cover_image_url
      ? '<img src="' + escapeHtml(item.cover_image_url) + '" alt="' + escapeHtml(item.title) + '" loading="lazy">'
      : '<span class="visual-letter">' + escapeHtml(initials(item.title)) + '</span>';
    return '<article class="portfolio-card"><div class="portfolio-visual visual-' + (index % 4) + '">' + visual + '</div><div class="portfolio-info"><div><span>' + escapeHtml(item.category) + '</span><h3>' + escapeHtml(item.title) + '</h3></div>' + (item.project_url ? '<a class="portfolio-arrow" href="' + escapeHtml(item.project_url) + '" target="_blank" rel="noopener" aria-label="Open project">↗</a>' : '<span class="portfolio-arrow">✳</span>') + '</div></article>';
  }).join("");
}
function renderJournal(rows) {
  $("#journal-grid").innerHTML = rows.length ? rows.map((item, index) =>
    '<article class="journal-card"><div class="journal-art">' + (item.cover_image_url ? '<img src="' + escapeHtml(item.cover_image_url) + '" alt="" loading="lazy">' : ["✳", "B.", "↗"][index % 3]) + '</div><div class="journal-content"><div class="journal-date">' + escapeHtml(formatDate(item.published_at || item.created_at)) + '</div><h3>' + escapeHtml(item.title) + '</h3><p>' + escapeHtml(item.excerpt) + '</p><button class="journal-read" data-read-article="' + escapeHtml(item.id) + '">Read note ↗</button></div></article>'
  ).join("") : '<div class="loading-card">Studio notes and useful ideas will appear here soon.</div>';
}
let journalCache = [];
async function loadPublicSite() {
  const results = await Promise.all([
    supabase.from("services").select("id,title,slug,category,description,details,price_label,sort_order").eq("active", true).order("sort_order"),
    supabase.from("portfolio_items").select("id,title,slug,category,summary,description,cover_image_url,project_url,featured,created_at").eq("published", true).order("featured", { ascending: false }).order("created_at", { ascending: false }).limit(8),
    supabase.from("journal_posts").select("id,title,slug,excerpt,body,cover_image_url,published_at,created_at").eq("published", true).order("published_at", { ascending: false }).limit(3),
    supabase.from("site_settings").select("key,value").eq("is_public", true)
  ]);
  const serviceResult = results[0], portfolioResult = results[1], journalResult = results[2], settingsResult = results[3];
  if (!serviceResult.error) {
    servicesCache = serviceResult.data || [];
    renderServices(servicesCache);
    populateServiceSelects();
  }
  if (!portfolioResult.error) renderPortfolio(portfolioResult.data || []);
  if (!journalResult.error) {
    journalCache = journalResult.data || [];
    renderJournal(journalCache);
  }
  if (!settingsResult.error) {
    const settings = Object.fromEntries((settingsResult.data || []).map(row => [row.key, row.value]));
    if (settings.tagline) $(".hero-lede").textContent = settings.tagline;
    if (settings.contact_email) {
      $("#contact-email").textContent = settings.contact_email;
      $("#contact-email").href = "mailto:" + settings.contact_email;
    }
    if (settings.location) $("#contact-location").textContent = settings.location;
    if (settings.contact_phone) {
      $("#contact-phone-label").hidden = false;
      $("#contact-phone").hidden = false;
      $("#contact-phone-label").textContent = "PHONE";
      $("#contact-phone").textContent = settings.contact_phone;
      $("#contact-phone").href = "tel:" + settings.contact_phone.replace(/[^+0-9]/g, "");
    }
    if (settings.whatsapp_number) {
      const number = settings.whatsapp_number.replace(/[^0-9]/g, "");
      if (number) {
        $("#contact-whatsapp-label").hidden = false;
        $("#contact-whatsapp").hidden = false;
        $("#contact-whatsapp-label").textContent = "WHATSAPP";
        $("#contact-whatsapp").textContent = settings.whatsapp_number;
        $("#contact-whatsapp").href = "https://wa.me/" + number;
      }
    }
    document.title = (settings.studio_name || "Bana Creative Studio") + " — Ideas made visible";
  }
}
function displayWorkspace() {
  $("#workspace").hidden = true;
  $("#admin-workspace").hidden = true;
  if (staffMode()) {
    $("#admin-workspace").hidden = false;
    $("#admin-name").textContent = profile.full_name || session.user.email;
    $("#admin-avatar").textContent = initials(profile.full_name || session.user.email);
    renderStaffTab(staffTab);
  } else {
    $("#workspace").hidden = false;
    $("#profile-name").textContent = profile?.full_name || session.user.email;
    $("#profile-email").textContent = session.user.email || "";
    $("#profile-avatar").textContent = initials(profile?.full_name || session.user.email);
    $("#profile-form [name='full_name']").value = profile?.full_name || "";
    $("#profile-form [name='phone']").value = profile?.phone || "";
    $("#profile-form [name='company']").value = profile?.company || "";
    loadClientPortal();
  }
}
async function handleSession(nextSession) {
  session = nextSession;
  profile = null;
  if (!session) {
    $("#account-button").textContent = "Client portal ↗";
    $("#workspace").hidden = true;
    $("#admin-workspace").hidden = true;
    closeAuth();
    return;
  }
  const result = await supabase.from("profiles").select("id,full_name,phone,company,avatar_url,role,created_at").eq("id", session.user.id).maybeSingle();
  if (result.error) {
    showToast(safeError(result.error, "Could not load your account."), true);
    return;
  }
  profile = result.data;
  $("#account-button").textContent = "My workspace ↗";
  closeAuth();
  displayWorkspace();
}
async function loadClientPortal() {
  if (!session || staffMode()) return;
  const [projectsResult, invoicesResult] = await Promise.all([
    supabase.from("client_projects").select("id,title,service,status,progress,budget,currency,due_date,created_at").eq("client_id", session.user.id).order("created_at", { ascending: false }),
    supabase.from("invoices").select("id,invoice_number,description,amount,paid,currency,due_date,status,created_at").eq("client_id", session.user.id).order("created_at", { ascending: false })
  ]);
  if (projectsResult.error) showToast(safeError(projectsResult.error), true);
  if (invoicesResult.error) showToast(safeError(invoicesResult.error), true);
  const projects = projectsResult.data || [];
  const invoices = invoicesResult.data || [];
  $("#portal-stats").innerHTML =
    '<div class="stat-card"><span>PROJECTS</span><strong>' + projects.length + '</strong></div>' +
    '<div class="stat-card"><span>IN PROGRESS</span><strong>' + projects.filter(x => x.status !== "Completed").length + '</strong></div>' +
    '<div class="stat-card"><span>INVOICES</span><strong>' + invoices.length + '</strong></div>';
  $("#client-projects").innerHTML = projects.length ? projects.map(project =>
    '<div class="data-row"><div><strong>' + escapeHtml(project.title) + '</strong><small>' + escapeHtml(project.service) + ' · ' + escapeHtml(formatDate(project.created_at)) + (project.due_date ? ' · Due ' + escapeHtml(formatDate(project.due_date)) : '') + '</small><div class="progress-track"><span style="width:' + Number(project.progress || 0) + '%"></span></div><small>' + Number(project.progress || 0) + '% complete</small></div><span class="status-tag">' + escapeHtml(project.status) + '</span></div>'
  ).join("") : '<div class="empty-state">No active projects yet. Use the form to send your first project request.</div>';
  $("#client-invoices").innerHTML = invoices.length ? invoices.map(invoice =>
    '<div class="data-row"><div><strong>' + escapeHtml(invoice.invoice_number) + ' · ' + escapeHtml(formatMoney(invoice.amount, invoice.currency)) + '</strong><small>' + escapeHtml(invoice.description) + ' · Due ' + escapeHtml(formatDate(invoice.due_date)) + '</small></div><span class="status-tag">' + escapeHtml(invoice.status) + '</span></div>'
  ).join("") : '<div class="empty-state">Invoices will appear here when the studio issues them.</div>';
  const projectIds = projects.map(x => x.id);
  $("#client-message-project").innerHTML = '<option value="">Choose a project</option>' + projects.map(x => '<option value="' + escapeHtml(x.id) + '">' + escapeHtml(x.title) + '</option>').join("");
  if (!projectIds.length) {
    $("#client-messages").innerHTML = '<div class="empty-state">Start a project to open a conversation with the studio.</div>';
    return;
  }
  const messagesResult = await supabase.from("project_messages").select("id,project_id,sender_id,body,created_at").in("project_id", projectIds).order("created_at", { ascending: false }).limit(25);
  const messages = messagesResult.data || [];
  $("#client-messages").innerHTML = messages.length ? messages.map(message =>
    '<div class="data-row"><div><strong>' + (message.sender_id === session.user.id ? 'You' : 'Studio team') + '</strong><small>' + escapeHtml(formatDate(message.created_at)) + ' · ' + escapeHtml(projects.find(p => p.id === message.project_id)?.title || "Project") + '</small><p class="message-body">' + escapeHtml(message.body) + '</p></div></div>'
  ).join("") : '<div class="empty-state">No project messages yet.</div>';
}
async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) showToast(safeError(error), true);
  else {
    profile = null;
    session = null;
    $("#workspace").hidden = true;
    $("#admin-workspace").hidden = true;
    $("#account-button").textContent = "Client portal ↗";
    showToast("You have signed out.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

async function renderStaffTab(tab) {
  if (!staffMode()) return;
  staffTab = tab;
  $$(".admin-nav button").forEach(button => button.classList.toggle("active", button.dataset.tab === tab));
  const panel = $("#admin-panel");
  panel.innerHTML = '<div class="loading-card">Loading ' + escapeHtml(tab) + '…</div>';
  if (tab === "overview") return renderOverview(panel);
  if (tab === "leads") return renderLeads(panel);
  if (tab === "projects") return renderStaffProjects(panel);
  if (tab === "messages") return renderStaffMessages(panel);
  if (tab === "clients") return renderClients(panel);
  if (tab === "services") return renderCatalog(panel, "services");
  if (tab === "portfolio") return renderCatalog(panel, "portfolio_items");
  if (tab === "journal") return renderCatalog(panel, "journal_posts");
  if (tab === "invoices") return renderInvoices(panel);
  if (tab === "expenses") return renderExpenses(panel);
  if (tab === "reports") return renderReports(panel);
  if (tab === "activity") return renderActivity(panel);
  if (tab === "settings") return renderSettings(panel);
}
function pageTitle(kicker, title, subtitle) {
  return '<div class="admin-title"><div><span class="mini-label">' + kicker + '</span><h3>' + title + '</h3><p>' + (subtitle || "") + '</p></div></div>';
}
async function renderOverview(panel) {
  const tables = ["profiles", "leads", "client_projects", "invoices", "expenses"];
  const counts = await Promise.all(tables.map(table => supabase.from(table).select("*", { count: "exact", head: true })));
  const nums = counts.map(result => result.count || 0);
  const recent = await supabase.from("leads").select("id,name,email,service,status,created_at").order("created_at", { ascending: false }).limit(5);
  panel.innerHTML = pageTitle("STUDIO AT A GLANCE", "Good work starts here.", "A live snapshot of your studio workspace.") +
    '<div class="admin-stats">' + ["CLIENTS","ENQUIRIES","PROJECTS","INVOICES","EXPENSE RECORDS"].map((label,i) => '<div class="admin-stat"><span>' + label + '</span><strong>' + nums[i] + '</strong></div>').join("") + '</div>' +
    '<h4 class="table-heading">Latest enquiries</h4>' + (recent.data?.length ? tableHtml(["NAME","EMAIL","SERVICE","STATUS","DATE"], recent.data.map(x => [escapeHtml(x.name),escapeHtml(x.email),escapeHtml(x.service),escapeHtml(x.status),formatDate(x.created_at)])) : '<div class="empty-state">New enquiries will appear here.</div>');
}
function tableHtml(headers, rows) {
  return '<div class="admin-table-wrap"><table class="admin-table"><thead><tr>' + headers.map(x => '<th>' + x + '</th>').join("") + '</tr></thead><tbody>' +
    (rows.length ? rows.map(row => '<tr>' + row.map(value => '<td>' + value + '</td>').join("") + '</tr>').join("") : '<tr><td colspan="' + headers.length + '">No records yet.</td></tr>') +
    '</tbody></table></div>';
}
async function renderLeads(panel) {
  const result = await supabase.from("leads").select("*").order("created_at", { ascending: false }).limit(100);
  if (result.error) { panel.innerHTML = pageTitle("CLIENT PIPELINE","Enquiries","") + '<div class="empty-state">' + escapeHtml(safeError(result.error)) + '</div>'; return; }
  const rows = result.data || [];
  panel.innerHTML = pageTitle("CLIENT PIPELINE","Enquiries","Review new briefs and move each conversation forward.") +
    (rows.length ? '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>CONTACT</th><th>BRIEF</th><th>RECEIVED</th><th>STATUS & NOTES</th></tr></thead><tbody>' +
      rows.map(x => '<tr><td><strong>' + escapeHtml(x.name) + '</strong><small>' + escapeHtml(x.email) + '</small><small>' + escapeHtml(x.phone) + '</small></td><td><strong>' + escapeHtml(x.service || "General enquiry") + '</strong><small>' + escapeHtml((x.message || "").slice(0,120)) + '</small></td><td>' + escapeHtml(formatDate(x.created_at)) + '</td><td><select data-lead-status="' + escapeHtml(x.id) + '">' + ["New","Contacted","Proposal Sent","Converted","Lost"].map(s => '<option' + (s===x.status?' selected':'') + '>' + s + '</option>').join("") + '</select><input data-lead-notes="' + escapeHtml(x.id) + '" value="' + escapeHtml(x.internal_notes || "") + '" maxlength="2000" placeholder="Internal notes"><button class="table-action" data-lead-save="' + escapeHtml(x.id) + '">Save</button></td></tr>').join("") +
      '</tbody></table></div>' : '<div class="empty-state">No enquiries received yet.</div>');
}
async function getStaffProjects() {
  const result = await supabase.from("client_projects").select("*").order("created_at", { ascending: false }).limit(150);
  staffProjects = result.data || [];
  const ids = Array.from(new Set(staffProjects.map(x => x.client_id)));
  const clients = ids.length ? await supabase.from("profiles").select("id,full_name,company,phone").in("id", ids) : { data: [] };
  staffClients = clients.data || [];
  return staffProjects;
}
async function renderStaffProjects(panel) {
  const rows = await getStaffProjects();
  panel.innerHTML = pageTitle("DELIVERY TRACKER","Projects","Update progress and keep clients informed.") +
    (rows.length ? '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>PROJECT</th><th>CLIENT</th><th>PROGRESS</th><th>STATUS</th><th>DUE DATE</th><th>ACTION</th></tr></thead><tbody>' +
      rows.map(x => '<tr><td><strong>' + escapeHtml(x.title) + '</strong><small>' + escapeHtml(x.service) + '</small></td><td>' + escapeHtml(staffClients.find(c=>c.id===x.client_id)?.full_name || "Client") + '</td><td><input type="number" min="0" max="100" value="' + Number(x.progress) + '" data-progress="' + escapeHtml(x.id) + '"></td><td><select data-project-status="' + escapeHtml(x.id) + '">' + ["Inquiry Received","Planning","In Progress","Review","Completed","On Hold"].map(s=>'<option' + (s===x.status?' selected':'') + '>'+s+'</option>').join("") + '</select></td><td>' + escapeHtml(x.due_date || "—") + '</td><td><button class="table-action" data-project-save="' + escapeHtml(x.id) + '">Update</button></td></tr>').join("") +
      '</tbody></table></div>' : '<div class="empty-state">No project requests yet.</div>');
}
async function renderStaffMessages(panel) {
  const result = await supabase.from("project_messages").select("id,project_id,sender_id,body,created_at").order("created_at", { ascending: false }).limit(75);
  const projects = await getStaffProjects();
  panel.innerHTML = pageTitle("CLIENT COMMUNICATION","Messages","Send updates and reply to project conversations.") +
    '<form class="staff-form" id="staff-message-form"><h4>Send a project message</h4><div class="staff-fields"><label>Project<select name="project_id" required><option value="">Choose project</option>' + projects.map(p=>'<option value="'+escapeHtml(p.id)+'">'+escapeHtml(p.title)+'</option>').join("") + '</select></label><label>Message<input name="body" required maxlength="5000" placeholder="Write an update for the client…"></label></div><button class="button button-dark" type="submit">Send message ↗</button></form>' +
    (result.data?.length ? result.data.map(m=>'<div class="data-row"><div><strong>'+escapeHtml(projects.find(p=>p.id===m.project_id)?.title || "Project")+'</strong><small>'+escapeHtml(formatDate(m.created_at))+' · '+(m.sender_id===session.user.id?'You':'Client / studio')+'</small><p class="message-body">'+escapeHtml(m.body)+'</p></div></div>').join("") : '<div class="empty-state">No messages yet.</div>');
}
async function renderClients(panel) {
  const result = await supabase.from("profiles").select("id,full_name,phone,company,role,created_at").order("created_at", { ascending: false }).limit(200);
  panel.innerHTML = pageTitle("PEOPLE","Clients & team","Account access is protected. Assign staff roles through the secure SQL setup instructions.") +
    (result.data?.length ? tableHtml(["NAME","COMPANY","PHONE","ACCESS","JOINED"], result.data.map(x=>[
      '<strong>'+escapeHtml(x.full_name || "Unnamed")+'</strong><small>'+escapeHtml(x.id.slice(0,8))+'…</small>',
      escapeHtml(x.company || "—"),escapeHtml(x.phone || "—"),escapeHtml(x.role),escapeHtml(formatDate(x.created_at))
    ])) : '<div class="empty-state">Registered accounts will appear here.</div>') +
    '<p class="staff-note">For security, this page does not allow client-side promotion to staff or owner. Use the one-time owner setup in the repository README, then use a trusted SQL session to grant additional staff roles.</p>';
}
const tableMeta = {
  services: { table:"services", title:"Services", subtitle:"Control the services shown on the public website.", fields:[["title","Title","text",true],["slug","URL slug","text",true],["category","Category","text",false],["description","Short description","textarea",true],["details","Full details","textarea",false],["price_label","Price label","text",false],["sort_order","Sort order","number",false],["active","Visible on site","checkbox",false]] },
  portfolio_items: { table:"portfolio_items", title:"Portfolio", subtitle:"Publish selected work and case studies.", fields:[["title","Project title","text",true],["slug","URL slug","text",true],["category","Category","text",false],["summary","Short summary","textarea",false],["description","Case study","textarea",false],["cover_image_url","Cover image URL","url",false],["project_url","Project URL","url",false],["featured","Featured","checkbox",false],["published","Published","checkbox",false]] },
  journal_posts: { table:"journal_posts", title:"Journal", subtitle:"Write and publish studio notes.", fields:[["title","Article title","text",true],["slug","URL slug","text",true],["excerpt","Excerpt","textarea",false],["body","Article body","textarea",false],["cover_image_url","Cover image URL","url",false],["published","Published","checkbox",false]] }
};
async function renderCatalog(panel, key) {
  const meta = tableMeta[key];
  const result = await supabase.from(key).select("*").order("created_at", { ascending: false }).limit(100);
  if (result.error) { panel.innerHTML = pageTitle("CONTENT MANAGEMENT",meta.title,meta.subtitle) + '<div class="empty-state">' + escapeHtml(safeError(result.error)) + '</div>'; return; }
  const fields = meta.fields.map(field => {
    const name=field[0], label=field[1], type=field[2], required=field[3];
    if (type==="checkbox") return '<label class="check-row"><input type="checkbox" name="'+name+'"> '+label+'</label>';
    if (type==="textarea") return '<label>'+label+'<textarea name="'+name+'" rows="2" '+(required?'required':'')+'></textarea></label>';
    if (name==="cover_image_url") return '<label>'+label+'<input name="'+name+'" type="url" placeholder="Paste an image URL or upload below"></label><label class="upload-label">Upload from this device<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-cover-upload></label>';
    return '<label>'+label+'<input name="'+name+'" type="'+type+'" '+(required?'required':'')+'></label>';
  }).join("");
  panel.innerHTML = pageTitle("CONTENT MANAGEMENT",meta.title,meta.subtitle) +
    '<form class="staff-form" data-record-form="'+key+'"><h4 id="record-form-title">Add '+meta.title.toLowerCase()+'</h4><input type="hidden" name="id"><div class="staff-fields">'+fields+'</div><button class="button button-dark" type="submit">Save item ↗</button> <button class="table-action" type="button" data-reset-form="'+key+'">Clear form</button></form>' +
    (result.data?.length ? '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>ITEM</th><th>DETAIL</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>' +
      result.data.map(row=>'<tr><td><strong>'+escapeHtml(row.title)+'</strong><small>'+escapeHtml(row.slug)+'</small></td><td>'+escapeHtml(row.category || row.excerpt || row.description || "—")+'</td><td>'+((row.active ?? row.published) ? '<span class="status-tag">Visible</span>' : '<span class="status-tag">Draft</span>')+'</td><td><button class="table-action" data-edit="'+key+'" data-id="'+escapeHtml(row.id)+'">Edit</button> <button class="table-action danger" data-delete="'+key+'" data-id="'+escapeHtml(row.id)+'">Delete</button></td></tr>').join("") +
      '</tbody></table></div>' : '<div class="empty-state">No items yet. Add your first one above.</div>');
  panel.dataset.catalog = key;
  panel.dataset.rows = JSON.stringify(result.data || []);
}
async function renderInvoices(panel) {
  const [result, clients, projects] = await Promise.all([
    supabase.from("invoices").select("*").order("created_at", { ascending: false }).limit(100),
    supabase.from("profiles").select("id,full_name").order("full_name"),
    supabase.from("client_projects").select("id,title").order("created_at", { ascending: false })
  ]);
  staffClients = clients.data || [];
  if (result.error) { panel.innerHTML = pageTitle("FINANCE","Invoices","") + '<div class="empty-state">' + escapeHtml(safeError(result.error)) + '</div>'; return; }
  panel.innerHTML = pageTitle("FINANCE","Invoices","Create invoices and reconcile recorded payments. Update payment status only after verification.") +
    '<form class="staff-form" id="invoice-form"><h4>Create invoice</h4><div class="staff-fields"><label>Client<select name="client_id" required><option value="">Choose client</option>'+staffClients.map(c=>'<option value="'+escapeHtml(c.id)+'">'+escapeHtml(c.full_name || c.id.slice(0,8))+'</option>').join("")+'</select></label><label>Project<select name="project_id"><option value="">Not linked</option>'+(projects.data||[]).map(p=>'<option value="'+escapeHtml(p.id)+'">'+escapeHtml(p.title)+'</option>').join("")+'</select></label><label>Invoice number<input name="invoice_number" required placeholder="BCS-001"></label><label>Description<input name="description" placeholder="Design milestone"></label><label>Amount<input name="amount" type="number" min="0" step="1" required></label><label>Paid<input name="paid" type="number" min="0" step="1" value="0"></label><label>Currency<select name="currency"><option>UGX</option><option>USD</option><option>EUR</option><option>GBP</option></select></label><label>Due date<input name="due_date" type="date"></label><label>Status<select name="status"><option>Unpaid</option><option>Partially Paid</option><option>Paid</option><option>Overdue</option><option>Cancelled</option></select></label></div><button class="button button-dark" type="submit">Save invoice ↗</button></form>' +
    (result.data?.length ? '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>INVOICE</th><th>CLIENT</th><th>AMOUNT</th><th>PAID</th><th>DUE</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>' +
      result.data.map(x=>'<tr><td><strong>'+escapeHtml(x.invoice_number)+'</strong><small>'+escapeHtml(x.description)+'</small></td><td>'+escapeHtml(staffClients.find(c=>c.id===x.client_id)?.full_name || x.client_id.slice(0,8))+'</td><td>'+escapeHtml(formatMoney(x.amount,x.currency))+'</td><td><input type="number" min="0" max="'+Number(x.amount)+'" step="1" value="'+Number(x.paid||0)+'" data-invoice-paid="'+escapeHtml(x.id)+'"></td><td>'+escapeHtml(formatDate(x.due_date))+'</td><td><select data-invoice-status="'+escapeHtml(x.id)+'">'+["Unpaid","Partially Paid","Paid","Overdue","Cancelled"].map(s=>'<option'+(s===x.status?' selected':'')+'>'+s+'</option>').join("")+'</select></td><td><button class="table-action" data-invoice-save="'+escapeHtml(x.id)+'">Save</button> <button class="table-action danger" data-invoice-delete="'+escapeHtml(x.id)+'">Delete</button></td></tr>').join("") +
      '</tbody></table></div>' : '<div class="empty-state">No invoices yet.</div>');
}
async function renderExpenses(panel) {
  const result = await supabase.from("expenses").select("*").order("expense_date", { ascending: false }).limit(100);
  if (result.error) { panel.innerHTML = pageTitle("FINANCE","Expenses","") + '<div class="empty-state">' + escapeHtml(safeError(result.error)) + '</div>'; return; }
  panel.innerHTML = pageTitle("FINANCE","Expenses","Track studio operating costs and remove incorrect entries.") +
    '<form class="staff-form" id="expense-form"><h4>Add expense</h4><div class="staff-fields"><label>Title<input name="title" required></label><label>Category<input name="category" placeholder="Software, travel, production"></label><label>Amount<input name="amount" type="number" min="0" step="1" required></label><label>Currency<select name="currency"><option>UGX</option><option>USD</option><option>EUR</option><option>GBP</option></select></label><label>Date<input name="expense_date" type="date"></label><label>Notes<input name="notes"></label></div><button class="button button-dark" type="submit">Save expense ↗</button></form>' +
    (result.data?.length ? '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>EXPENSE</th><th>CATEGORY</th><th>AMOUNT</th><th>DATE</th><th>NOTES</th><th>ACTION</th></tr></thead><tbody>' +
      result.data.map(x=>'<tr><td>'+escapeHtml(x.title)+'</td><td>'+escapeHtml(x.category)+'</td><td>'+escapeHtml(formatMoney(x.amount,x.currency))+'</td><td>'+escapeHtml(formatDate(x.expense_date))+'</td><td>'+escapeHtml(x.notes)+'</td><td><button class="table-action danger" data-expense-delete="'+escapeHtml(x.id)+'">Delete</button></td></tr>').join("") +
      '</tbody></table></div>' : '<div class="empty-state">No expenses recorded yet.</div>');
}
async function renderReports(panel) {
  const [invoices, expenses, projects, leads] = await Promise.all([
    supabase.from("invoices").select("amount,paid,currency"),
    supabase.from("expenses").select("amount,currency"),
    supabase.from("client_projects").select("status,progress"),
    supabase.from("leads").select("status")
  ]);
  const totals = new Map();
  const bucket = currency => {
    const key = currency || "UGX";
    if (!totals.has(key)) totals.set(key, { currency:key, paid:0, outstanding:0, expenses:0 });
    return totals.get(key);
  };
  for (const row of invoices.data || []) {
    const item = bucket(row.currency);
    item.paid += Number(row.paid || 0);
    item.outstanding += Math.max(0, Number(row.amount || 0) - Number(row.paid || 0));
  }
  for (const row of expenses.data || []) bucket(row.currency).expenses += Number(row.amount || 0);
  const currencyRows = Array.from(totals.values()).sort((a,b)=>a.currency.localeCompare(b.currency));
  panel.innerHTML = pageTitle("STUDIO PERFORMANCE","Reports","Financial totals are separated by currency; no exchange rates are assumed.") +
    (currencyRows.length ? tableHtml(["CURRENCY","PAYMENTS RECORDED","OUTSTANDING","EXPENSES","NET"],currencyRows.map(x=>[
      escapeHtml(x.currency),escapeHtml(formatMoney(x.paid,x.currency)),escapeHtml(formatMoney(x.outstanding,x.currency)),
      escapeHtml(formatMoney(x.expenses,x.currency)),escapeHtml(formatMoney(x.paid-x.expenses,x.currency))
    ])) : '<div class="empty-state">Financial records will appear here.</div>') +
    '<div class="admin-stats" style="margin-top:18px"><div class="admin-stat"><span>ACTIVE PROJECTS</span><strong>'+((projects.data||[]).filter(x=>x.status!=="Completed").length)+'</strong></div><div class="admin-stat"><span>COMPLETED PROJECTS</span><strong>'+((projects.data||[]).filter(x=>x.status==="Completed").length)+'</strong></div><div class="admin-stat"><span>NEW ENQUIRIES</span><strong>'+((leads.data||[]).filter(x=>x.status==="New").length)+'</strong></div><div class="admin-stat"><span>CONVERTED ENQUIRIES</span><strong>'+((leads.data||[]).filter(x=>x.status==="Converted").length)+'</strong></div></div>';
}
async function renderActivity(panel) {
  const result = await supabase.from("activity_logs")
    .select("id,actor_id,action,entity,entity_id,created_at")
    .order("created_at", { ascending: false }).limit(100);
  if (result.error) {
    panel.innerHTML = pageTitle("AUDIT TRAIL","Activity","") +
      '<div class="empty-state">' + escapeHtml(safeError(result.error)) + '</div>';
    return;
  }
  const entries = result.data || [];
  const ids = Array.from(new Set(entries.map(entry => entry.actor_id).filter(Boolean)));
  const profiles = ids.length
    ? await supabase.from("profiles").select("id,full_name").in("id", ids)
    : { data: [] };
  const names = new Map((profiles.data || []).map(person => [person.id, person.full_name || "Team member"]));
  panel.innerHTML = pageTitle("AUDIT TRAIL","Activity","Recent changes made inside the studio workspace.") +
    (entries.length ? tableHtml(["WHO","ACTION","AREA","RECORD","WHEN"], entries.map(entry => [
      escapeHtml(names.get(entry.actor_id) || "System"),
      escapeHtml(entry.action.replace(/_/g, " ")),
      escapeHtml(entry.entity || "—"),
      escapeHtml(entry.entity_id ? entry.entity_id.slice(0, 8) + "…" : "—"),
      escapeHtml(formatDate(entry.created_at))
    ])) : '<div class="empty-state">Studio activity will appear here after the team starts working.</div>');
}
async function renderSettings(panel) {
  const result = await supabase.from("site_settings").select("*").order("key");
  panel.innerHTML = pageTitle("PUBLIC WEBSITE","Studio settings","Manage the public contact details shown on the site.") +
    '<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>KEY</th><th>VALUE</th><th>PUBLIC</th><th>ACTION</th></tr></thead><tbody>' +
    (result.data||[]).map(x=>'<tr><td>'+escapeHtml(x.key)+'</td><td><input data-setting-value="'+escapeHtml(x.key)+'" value="'+escapeHtml(x.value)+'"></td><td>'+(x.is_public?"Yes":"No")+'</td><td><button class="table-action" data-setting-save="'+escapeHtml(x.key)+'">Save</button></td></tr>').join("") +
    '</tbody></table></div><p class="staff-note">Only public site details should be marked public. Never store passwords, API secrets or private client information in website settings.</p>';
}
async function updateCatalogForm(form) {
  const key = form.dataset.recordForm;
  const meta = tableMeta[key];
  const data = {};
  for (const [name,label,type] of meta.fields) {
    const el = form.elements[name];
    if (!el) continue;
    data[name] = type === "checkbox" ? el.checked : el.value.trim();
    if (name === "sort_order") data[name] = Number(data[name] || 0);
    if ((name === "slug") && !data[name]) data[name] = slugify(data.title);
  }
  const id = form.elements.id.value;
  const result = id ? await supabase.from(key).update(data).eq("id",id) : await supabase.from(key).insert(data);
  if (result.error) showToast(safeError(result.error), true);
  else {
    await audit(id ? "updated" : "created", key, id || null);
    showToast("Saved successfully.");
    await renderStaffTab(key==="services"?"services":key==="portfolio_items"?"portfolio":"journal");
    await loadPublicSite();
  }
}
async function removeRecord(table, id) {
  if (!confirm("Delete this record? This cannot be undone.")) return;
  const { error } = await supabase.from(table).delete().eq("id",id);
  if (error) showToast(safeError(error),true);
  else { await audit("deleted", table, id); showToast("Record deleted."); await renderStaffTab(staffTab); await loadPublicSite(); }
}
async function staffFormSubmit(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  if (form.id === "invoice-form") {
    ["amount","paid"].forEach(k=>data[k]=Number(data[k]||0));
    data.project_id = data.project_id || null;
    data.due_date = data.due_date || null;
    const {error} = await supabase.from("invoices").insert(data);
    if (error) showToast(safeError(error),true); else { await audit("created","invoices"); showToast("Invoice saved."); await renderStaffTab("invoices");}
  } else if (form.id === "expense-form") {
    data.amount=Number(data.amount||0); data.expense_date=data.expense_date || new Date().toISOString().slice(0,10);
    const {error} = await supabase.from("expenses").insert(data);
    if (error) showToast(safeError(error),true); else { await audit("created","expenses"); showToast("Expense saved."); await renderStaffTab("expenses");}
  } else if (form.id === "staff-message-form") {
    const {error} = await supabase.from("project_messages").insert({ project_id:data.project_id, sender_id:session.user.id, body:data.body.trim() });
    if (error) showToast(safeError(error),true); else { await audit("sent_message","project_messages"); showToast("Message sent."); await renderStaffTab("messages");}
  }
}
async function promoteStaffHint() {
  showToast("Staff roles must be assigned from the protected Supabase SQL editor.");
}

$("#mobile-menu").addEventListener("click", () => $("#main-nav").classList.toggle("open"));
$("#main-nav").addEventListener("click", event => { if (event.target.closest("a")) $("#main-nav").classList.remove("open"); });
$$("[data-auth]").forEach(button => button.addEventListener("click", () => openAuth(button.dataset.auth || "login")));
$("#auth-close").addEventListener("click", closeAuth);
$("#auth-modal").addEventListener("click", event => { if (event.target === $("#auth-modal")) closeAuth(); });
$("#auth-switch").addEventListener("click", () => setAuthMode($("#auth-form").dataset.mode === "register" ? "login" : "register"));
$("#auth-reset").addEventListener("click", () => setAuthMode("reset"));
$("#auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget, mode = form.dataset.mode, data = Object.fromEntries(new FormData(form).entries());
  const button = $("#auth-submit"); setBusy(button,true,"Working…");
  try {
    if ((mode === "register" || mode === "recovery") && data.password !== data.password_confirm) {
      throw new Error("Your passwords do not match.");
    }
    if (mode === "recovery") {
      const result = await supabase.auth.updateUser({ password: data.password });
      if (result.error) throw result.error;
      form.reset(); setAuthMode("login"); closeAuth();
      showToast("Your password has been updated.");
    } else if (mode === "register") {
      const result = await supabase.auth.signUp({
        email: data.email.trim().toLowerCase(), password: data.password,
        options: { data: { full_name: data.full_name.trim() }, emailRedirectTo: cfg.siteUrl || window.location.href.split("#")[0] }
      });
      if (result.error) throw result.error;
      if (result.data.session) showToast("Account created. Welcome to the studio.");
      else showToast("Account created. Check your email to confirm your address.");
    } else if (mode === "reset") {
      const result = await supabase.auth.resetPasswordForEmail(data.email.trim().toLowerCase(), { redirectTo: cfg.siteUrl || window.location.href.split("#")[0] });
      if (result.error) throw result.error;
      showToast("Password reset instructions sent.");
      setAuthMode("login");
    } else {
      const result = await supabase.auth.signInWithPassword({ email: data.email.trim().toLowerCase(), password: data.password });
      if (result.error) throw result.error;
      showToast("Signed in successfully.");
    }
  } catch (error) { showToast(safeError(error),true); }
  finally { setBusy(button,false); }
});
supabase.auth.onAuthStateChange((event,nextSession)=>{
  setTimeout(async()=>{
    await handleSession(nextSession);
    if(event==="PASSWORD_RECOVERY") openAuth("recovery");
  },0);
});
supabase.auth.getSession().then(({data,error})=>{
  if(error)showToast(safeError(error),true);
  handleSession(data.session);
});
loadPublicSite().catch(error=>showToast(safeError(error,"Could not load the website content."),true));
$("#account-button").addEventListener("click", () => {
  if (session) {
    displayWorkspace();
    const target=staffMode()?$("#admin-workspace"):$("#workspace");
    target.scrollIntoView({behavior:"smooth"});
  } else openAuth("login");
});
$("#back-to-site").addEventListener("click",()=>window.scrollTo({top:0,behavior:"smooth"}));
$("#admin-back-to-site").addEventListener("click",()=>window.scrollTo({top:0,behavior:"smooth"}));
$("#logout-button").addEventListener("click",signOut);
$("#admin-logout").addEventListener("click",signOut);
$("#admin-nav").addEventListener("click",event=>{
  const button=event.target.closest("[data-tab]");
  if (button) renderStaffTab(button.dataset.tab);
});
$("#contact-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form=event.currentTarget, data=Object.fromEntries(new FormData(form).entries());
  const button=$("button[type='submit']",form); setBusy(button,true,"Sending…");
  const payload={name:data.name.trim(),email:data.email.trim().toLowerCase(),phone:data.phone.trim(),service:data.service,budget:data.budget,message:data.message.trim(),user_id:session?.user?.id || null};
  const {error}=await supabase.from("leads").insert(payload);
  if(error) showToast(safeError(error,"Could not send your enquiry."),true);
  else {form.reset();showToast("Thanks — your enquiry has been sent.");}
  setBusy(button,false);
});
$("#client-project-form").addEventListener("submit",async event=>{
  event.preventDefault();
  if(!session)return openAuth("login");
  const form=event.currentTarget,data=Object.fromEntries(new FormData(form).entries());
  const button=$("button[type='submit']",form);setBusy(button,true,"Submitting…");
  const {error}=await supabase.from("client_projects").insert({client_id:session.user.id,title:data.title.trim(),service:data.service,description:data.description.trim()});
  if(error)showToast(safeError(error),true);else{form.reset();showToast("Project request submitted.");await loadClientPortal();}
  setBusy(button,false);
});
$("#profile-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const data=Object.fromEntries(new FormData(event.currentTarget).entries());
  const {data:updated,error}=await supabase.from("profiles").update({full_name:data.full_name.trim(),phone:data.phone.trim(),company:data.company.trim()}).eq("id",session.user.id).select().single();
  if(error)showToast(safeError(error),true);else{profile=updated;$("#profile-name").textContent=profile.full_name;$("#profile-avatar").textContent=initials(profile.full_name);showToast("Profile updated.");}
});
$("#client-message-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const data=Object.fromEntries(new FormData(event.currentTarget).entries());
  if(!data.project_id)return showToast("Choose a project first.",true);
  const {error}=await supabase.from("project_messages").insert({project_id:data.project_id,sender_id:session.user.id,body:data.body.trim()});
  if(error)showToast(safeError(error),true);else{event.currentTarget.reset();showToast("Message sent.");await loadClientPortal();}
});
$("#admin-panel").addEventListener("click",async event=>{
  const leadSave=event.target.closest("[data-lead-save]");
  if(leadSave){
    const id=leadSave.dataset.leadSave, status=$("[data-lead-status='"+id+"']").value;
    const internal_notes=$("[data-lead-notes='"+id+"']").value;
    const {error}=await supabase.from("leads").update({status,internal_notes}).eq("id",id);
    if(error)showToast(safeError(error),true);else{await audit("updated","leads",id);showToast("Enquiry updated.");await renderStaffTab("leads");}
    return;
  }
  const projectSave=event.target.closest("[data-project-save]");
  if(projectSave){
    const id=projectSave.dataset.projectSave, status=$("[data-project-status='"+id+"']").value, progress=Number($("[data-progress='"+id+"']").value);
    const {error}=await supabase.from("client_projects").update({status,progress}).eq("id",id);
    if(error)showToast(safeError(error),true);else{await audit("updated","client_projects",id);showToast("Project updated.");await renderStaffTab("projects");}
    return;
  }
  const invoiceSave=event.target.closest("[data-invoice-save]");
  if(invoiceSave){
    const id=invoiceSave.dataset.invoiceSave;
    const paid=Number($("[data-invoice-paid='"+id+"']").value);
    const amount=Number($("[data-invoice-paid='"+id+"']").max);
    const status=$("[data-invoice-status='"+id+"']").value;
    if(!Number.isFinite(paid)||paid<0||paid>amount)return showToast("Paid amount must be between zero and the invoice total.",true);
    const {error}=await supabase.from("invoices").update({paid,status}).eq("id",id);
    if(error)showToast(safeError(error),true);else{await audit("updated","invoices",id);showToast("Invoice updated.");await renderStaffTab("invoices");}
    return;
  }
  const invoiceDelete=event.target.closest("[data-invoice-delete]");
  if(invoiceDelete){
    if(!confirm("Delete this invoice? This cannot be undone."))return;
    const id=invoiceDelete.dataset.invoiceDelete;
    const {error}=await supabase.from("invoices").delete().eq("id",id);
    if(error)showToast(safeError(error),true);else{await audit("deleted","invoices",id);showToast("Invoice deleted.");await renderStaffTab("invoices");}
    return;
  }
  const expenseDelete=event.target.closest("[data-expense-delete]");
  if(expenseDelete){
    if(!confirm("Delete this expense? This cannot be undone."))return;
    const id=expenseDelete.dataset.expenseDelete;
    const {error}=await supabase.from("expenses").delete().eq("id",id);
    if(error)showToast(safeError(error),true);else{await audit("deleted","expenses",id);showToast("Expense deleted.");await renderStaffTab("expenses");}
    return;
  }
  const edit=event.target.closest("[data-edit]");
  if(edit){
    const form=$("[data-record-form='"+edit.dataset.edit+"']");
    const rows=JSON.parse($("#admin-panel").dataset.rows||"[]");
    const row=rows.find(x=>x.id===edit.dataset.id);
    if(!row||!form)return;
    form.elements.id.value=row.id;
    tableMeta[edit.dataset.edit].fields.forEach(field=>{
      const el=form.elements[field[0]];
      if(!el)return;
      if(field[2]==="checkbox")el.checked=!!row[field[0]];
      else el.value=row[field[0]] ?? "";
    });
    $("#record-form-title").textContent="Edit item";
    form.scrollIntoView({behavior:"smooth",block:"center"});
    return;
  }
  const reset=event.target.closest("[data-reset-form]");
  if(reset){const form=$("[data-record-form='"+reset.dataset.resetForm+"']");form.reset();form.elements.id.value="";$("#record-form-title").textContent="Add "+tableMeta[reset.dataset.resetForm].title.toLowerCase();return;}
  const remove=event.target.closest("[data-delete]");
  if(remove)return removeRecord(remove.dataset.delete,remove.dataset.id);
  const settingSave=event.target.closest("[data-setting-save]");
  if(settingSave){
    const key=settingSave.dataset.settingSave,value=$("[data-setting-value='"+key+"']").value;
    const {error}=await supabase.from("site_settings").update({value}).eq("key",key);
    if(error)showToast(safeError(error),true);else{await audit("updated","site_settings");showToast("Setting saved.");await loadPublicSite();}
  }
});
$("#admin-panel").addEventListener("change",event=>{
  const upload=event.target.closest("[data-cover-upload]");
  if(upload) uploadCatalogCover(upload);
});
$("#admin-panel").addEventListener("submit",async event=>{
  const form=event.target;
  if(form.matches("[data-record-form]")){event.preventDefault();return updateCatalogForm(form);}
  if(["invoice-form","expense-form","staff-message-form"].includes(form.id)){event.preventDefault();return staffFormSubmit(form);}
});
$("#journal-grid").addEventListener("click",event=>{
  const button=event.target.closest("[data-read-article]");
  if(!button)return;
  const article=journalCache.find(x=>x.id===button.dataset.readArticle);
  if(!article)return;
  $("#article-date").textContent=formatDate(article.published_at||article.created_at);
  $("#article-title").textContent=article.title;
  $("#article-body").textContent=article.body||article.excerpt;
  $("#article-modal").hidden=false;
});
$("#article-close").addEventListener("click",()=>$("#article-modal").hidden=true);
$("#article-modal").addEventListener("click",event=>{if(event.target===$("#article-modal"))$("#article-modal").hidden=true;});
document.addEventListener("keydown",event=>{if(event.key==="Escape"){closeAuth();$("#article-modal").hidden=true;}});
supabase.auth.onAuthStateChange((_event,nextSession)=>{setTimeout(()=>handleSession(nextSession),0);});
supabase.auth.getSession().then(({data,error})=>{
  if(error)showToast(safeError(error),true);
  handleSession(data.session);
});
loadPublicSite().catch(error=>showToast(safeError(error,"Could not load the website content."),true));
