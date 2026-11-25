mod parser;

use crate::{
    color::ColorData,
    workspace::{error, now, Result},
};
use parser::Parsers;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    fs::File,
    io::Read,
    path::{Component, Path, PathBuf},
};
use walkdir::WalkDir;

const MAX_BYTES: u64 = 512 * 1024;
const MAX_TOTAL: usize = 24 * 1024 * 1024;
const MAX_FILES: usize = 900;
const EXCLUDED: [&str; 10] = [
    "node_modules",
    "target",
    "dist",
    "out",
    "build",
    "coverage",
    "vendor",
    "public",
    "generated",
    "__snapshots__",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceLink {
    pub folder: PathBuf,
    pub exclusions: Vec<String>,
    pub scanned_at: u64,
    pub file_count: usize,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Snapshot {
    files: Vec<FileInfo>,
    stacks: Vec<String>,
    skipped: usize,
    truncated: bool,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct FileInfo {
    path: String,
    imports: Vec<String>,
    components: Vec<ComponentInfo>,
    definitions: Vec<Definition>,
    references: Vec<Reference>,
    routes: Vec<RouteInfo>,
    styles: Vec<StyleRule>,
    partial: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct ComponentInfo {
    name: String,
    line: usize,
    uses: Vec<String>,
    classes: Vec<String>,
    props: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Definition {
    name: String,
    value: String,
    line: usize,
    mode: String,
}
#[derive(Debug, Serialize, Deserialize)]
struct Reference {
    name: String,
    line: usize,
}
#[derive(Debug, Serialize, Deserialize)]
struct RouteInfo {
    path: String,
    line: usize,
}
#[derive(Debug, Serialize, Deserialize)]
struct StyleRule {
    property: String,
    value: String,
    line: usize,
    selector: String,
    media: String,
}

fn relative(root: &Path, file: &Path) -> String {
    file.strip_prefix(root)
        .unwrap_or(file)
        .components()
        .map(|piece| piece.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

fn read(path: &Path) -> std::io::Result<Option<String>> {
    let file = File::open(path)?;
    if !file.metadata()?.is_file() || file.metadata()?.len() > MAX_BYTES {
        return Ok(None);
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes)?;
    Ok((bytes.len() as u64 <= MAX_BYTES)
        .then(|| String::from_utf8(bytes).ok())
        .flatten())
}

fn extension(path: &Path) -> Option<&str> {
    path.extension()?.to_str().filter(|extension| {
        matches!(
            *extension,
            "js" | "jsx" | "mjs" | "cjs" | "ts" | "tsx" | "css" | "scss"
        )
    })
}

pub fn scan(root: &Path, exclusions: Vec<String>) -> Result<(SourceLink, Snapshot)> {
    let canonical = root.canonicalize()?;
    let root = canonical.as_path();
    if !root.is_dir() {
        return Err(error("소스 코드 폴더에 접근할 수 없습니다."));
    }
    if exclusions.len() > 30
        || exclusions
            .iter()
            .any(|name| name.len() > 80 || name.contains(['/', '\\']) || name.is_empty())
    {
        return Err(error("제외할 폴더 이름을 최대 30개 입력할 수 있습니다."));
    }
    let mut parsers = Parsers::new()?;
    let mut data = Snapshot::default();
    let mut scanned_bytes = 0;
    let walker = WalkDir::new(root)
        .follow_links(false)
        .max_depth(24)
        .sort_by_file_name();
    for (index, item) in walker
        .into_iter()
        .filter_entry(|entry| {
            let label = entry.file_name().to_string_lossy();
            entry.depth() == 0
                || (!label.starts_with('.')
                    && (!entry.file_type().is_dir()
                        || (!EXCLUDED.contains(&label.as_ref())
                            && !exclusions.iter().any(|name| name == label.as_ref()))))
        })
        .enumerate()
    {
        if index >= 22_000 || data.files.len() >= MAX_FILES || scanned_bytes >= MAX_TOTAL {
            data.truncated = true;
            break;
        }
        let entry = match item {
            Ok(entry) => entry,
            Err(_) => {
                data.skipped += 1;
                continue;
            }
        };
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        if path.file_name().is_some_and(|name| name == "package.json") && entry.depth() == 1 {
            if let Ok(Some(text)) = path.canonicalize().and_then(|path| {
                if path.starts_with(root) {
                    read(&path)
                } else {
                    Ok(None)
                }
            }) {
                if let Ok(package) = serde_json::from_str::<serde_json::Value>(&text) {
                    data.stacks = [
                        ("react", "React"),
                        ("next", "Next.js"),
                        ("vite", "Vite"),
                        ("react-router-dom", "React Router"),
                        ("tailwindcss", "Tailwind CSS"),
                        ("typescript", "TypeScript"),
                    ]
                    .into_iter()
                    .filter(|(key, _)| {
                        package["dependencies"].get(key).is_some()
                            || package["devDependencies"].get(key).is_some()
                    })
                    .map(|(_, label)| label.to_owned())
                    .collect();
                }
            }
            continue;
        }
        let Some(language) = extension(path) else {
            continue;
        };
        let path = match path.canonicalize() {
            Ok(path) if path.starts_with(root) => path,
            _ => {
                data.skipped += 1;
                continue;
            }
        };
        let text = match read(&path) {
            Ok(Some(text)) => text,
            _ => {
                data.skipped += 1;
                continue;
            }
        };
        scanned_bytes += text.len();
        let file = parsers.file(relative(root, &path), language, &text)?;
        data.files.push(file);
    }
    let link = SourceLink {
        folder: root.to_owned(),
        exclusions,
        scanned_at: now(),
        file_count: data.files.len(),
    };
    Ok((link, data))
}

pub fn store(connection: &Connection, data: &Snapshot) -> Result<()> {
    connection.execute_batch("CREATE TABLE IF NOT EXISTS source_scan (singleton INTEGER PRIMARY KEY CHECK(singleton = 1), data TEXT NOT NULL)")?;
    connection.execute(
        "INSERT INTO source_scan (singleton, data) VALUES (1, ?1) ON CONFLICT(singleton) DO UPDATE SET data=excluded.data",
        [serde_json::to_string(data)?],
    )?;
    Ok(())
}

pub fn load(connection: &Connection) -> Result<Snapshot> {
    let exists = connection
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'source_scan'",
            [],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
        .is_some();
    if !exists {
        return Ok(Snapshot::default());
    }
    let data: Option<String> = connection
        .query_row(
            "SELECT data FROM source_scan WHERE singleton=1",
            [],
            |row| row.get(0),
        )
        .optional()?;
    data.map_or_else(
        || Ok(Snapshot::default()),
        |data| Ok(serde_json::from_str(&data)?),
    )
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    file_count: usize,
    component_count: usize,
    variable_count: usize,
    partial_count: usize,
    skipped: usize,
    truncated: bool,
    stacks: Vec<String>,
    files: Vec<FileInfo>,
    dependencies: Vec<Dependency>,
    findings: Vec<Finding>,
}

#[derive(Debug, Serialize)]
struct Dependency {
    from: String,
    to: String,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Finding {
    kind: &'static str,
    role: String,
    mode: String,
    path: Option<String>,
    line: Option<usize>,
    actual: Option<String>,
    expected: Option<String>,
    affected: Vec<String>,
}

fn resolved_import(from: &str, target: &str, files: &BTreeSet<&str>) -> Option<String> {
    if !target.starts_with('.') {
        return None;
    }
    let parent = from.rsplit_once('/').map_or("", |(parent, _)| parent);
    let joined = Path::new(parent).join(target);
    let mut parts = Vec::new();
    for part in joined.components() {
        match part {
            Component::Normal(part) => parts.push(part.to_str()?),
            Component::CurDir => (),
            Component::ParentDir => {
                parts.pop()?;
            }
            _ => return None,
        }
    }
    let name = parts.join("/");
    if files.contains(name.as_str()) {
        return Some(name);
    }
    if let Some((basename, extension)) = name.rsplit_once('.') {
        if matches!(extension, "js" | "jsx" | "mjs") {
            for extension in ["ts", "tsx"] {
                let path = format!("{basename}.{extension}");
                if files.contains(path.as_str()) {
                    return Some(path);
                }
            }
        }
    }
    for extension in ["tsx", "ts", "jsx", "js", "mjs", "css", "scss"] {
        for path in [
            format!("{name}.{extension}"),
            format!("{name}/index.{extension}"),
        ] {
            if files.contains(path.as_str()) {
                return Some(path);
            }
        }
    }
    None
}

fn expected_tokens(colors: &ColorData) -> BTreeMap<(String, String), String> {
    if colors.groups.is_empty() {
        return BTreeMap::new();
    }
    let mut output = BTreeMap::new();
    for group in &colors.groups {
        for (step, hex) in &group.scale {
            output.insert(
                ("light".into(), format!("--color-{}-{step}", group.id)),
                hex.clone(),
            );
        }
    }
    let themes = colors.themes();
    for (mode, theme) in [("light", themes.light), ("dark", themes.dark)] {
        for (role, hex) in theme {
            output.insert((mode.into(), format!("--color-{role}")), hex);
        }
    }
    output
}

fn literal_value<'a>(
    value: &'a str,
    mode: &str,
    definitions: &BTreeMap<(String, String), Vec<(&'a FileInfo, &'a Definition)>>,
) -> Option<String> {
    let mut current = value;
    let mut visited = BTreeSet::new();
    loop {
        if let Some(hex) = crate::color::hex_value(current) {
            return Some(hex);
        }
        let body = current.strip_prefix("var(")?.strip_suffix(')')?;
        let (name, fallback) = body
            .split_once(',')
            .map_or((body, None), |(a, b)| (a, Some(b.trim())));
        let name = name.trim();
        if !visited.insert(name) {
            return None;
        }
        let choices = definitions
            .get(&(mode.into(), name.into()))
            .or_else(|| definitions.get(&("light".into(), name.into())));
        current = match choices {
            Some(choices) if choices.len() == 1 => &choices[0].1.value,
            Some(_) => return None,
            None => fallback?,
        };
    }
}

struct Impact<'a> {
    files: &'a [FileInfo],
    imports: BTreeMap<&'a str, Vec<&'a str>>,
    aliases: BTreeMap<String, BTreeSet<&'a str>>,
    uses: BTreeMap<&'a str, BTreeSet<&'a str>>,
}

impl<'a> Impact<'a> {
    fn new(files: &'a [FileInfo], dependencies: &'a [Dependency]) -> Self {
        let mut graph = Self {
            files,
            imports: BTreeMap::new(),
            aliases: BTreeMap::new(),
            uses: BTreeMap::new(),
        };
        for dependency in dependencies {
            graph
                .imports
                .entry(&dependency.to)
                .or_default()
                .push(&dependency.from);
        }
        for file in files {
            for definition in &file.definitions {
                graph
                    .uses
                    .entry(&definition.name)
                    .or_default()
                    .insert(&file.path);
                for token in parser::references(&definition.value) {
                    graph
                        .aliases
                        .entry(token)
                        .or_default()
                        .insert(&definition.name);
                }
            }
            for reference in &file.references {
                graph
                    .uses
                    .entry(&reference.name)
                    .or_default()
                    .insert(&file.path);
            }
        }
        graph
    }

    fn find(&self, name: &str) -> Vec<String> {
        let mut visited_tokens = BTreeSet::new();
        let mut tokens = VecDeque::from([name]);
        let mut files = VecDeque::new();
        while let Some(token) = tokens.pop_front() {
            if !visited_tokens.insert(token) {
                continue;
            }
            if let Some(aliases) = self.aliases.get(token) {
                tokens.extend(aliases);
            }
            if let Some(uses) = self.uses.get(token) {
                files.extend(uses);
            }
        }
        let mut visited_files = BTreeSet::new();
        while let Some(file) = files.pop_front() {
            if !visited_files.insert(file) {
                continue;
            }
            if let Some(imports) = self.imports.get(file) {
                files.extend(imports);
            }
        }
        self.files
            .iter()
            .filter(|file| visited_files.contains(file.path.as_str()))
            .flat_map(|file| {
                file.components
                    .iter()
                    .map(|component| format!("{} · {}", component.name, file.path))
            })
            .take(20)
            .collect()
    }
}

pub fn report(data: Snapshot, colors: &ColorData) -> Report {
    let paths: BTreeSet<_> = data.files.iter().map(|file| file.path.as_str()).collect();
    let mut dependencies = Vec::new();
    for file in &data.files {
        for import in &file.imports {
            if let Some(to) = resolved_import(&file.path, import, &paths) {
                dependencies.push(Dependency {
                    from: file.path.clone(),
                    to,
                });
            }
        }
    }
    let graph = Impact::new(&data.files, &dependencies);
    let mut impacts = BTreeMap::new();
    let mut impact = |name: &str| -> Vec<String> {
        impacts
            .entry(name.to_owned())
            .or_insert_with(|| graph.find(name))
            .clone()
    };
    let mut definitions: BTreeMap<_, Vec<_>> = BTreeMap::new();
    for file in &data.files {
        for definition in &file.definitions {
            definitions
                .entry((definition.mode.clone(), definition.name.clone()))
                .or_default()
                .push((file, definition));
        }
    }
    let code_names: BTreeSet<_> = definitions.keys().map(|(_, name)| name.as_str()).collect();
    let expected = expected_tokens(colors);
    let mut findings = Vec::new();
    for ((mode, name), hex) in &expected {
        if let Some(items) = definitions.get(&(mode.clone(), name.clone())) {
            for &(file, definition) in items {
                let comparable = literal_value(&definition.value, mode, &definitions);
                if comparable.as_ref() == Some(hex) {
                    continue;
                }
                findings.push(Finding {
                    kind: if comparable.is_some() {
                        "different"
                    } else {
                        "unresolved"
                    },
                    role: name.clone(),
                    mode: mode.clone(),
                    path: Some(file.path.clone()),
                    line: Some(definition.line),
                    actual: Some(definition.value.clone()),
                    expected: Some(hex.clone()),
                    affected: impact(name),
                });
            }
        } else {
            findings.push(Finding {
                kind: "missing",
                role: name.clone(),
                mode: mode.clone(),
                path: None,
                line: None,
                actual: None,
                expected: Some(hex.clone()),
                affected: Vec::new(),
            });
        }
    }
    let mut unknown = BTreeSet::new();
    for file in &data.files {
        for reference in &file.references {
            if unknown.len() >= 200 {
                break;
            }
            if !code_names.contains(reference.name.as_str()) && unknown.insert(&reference.name) {
                findings.push(Finding {
                    kind: "undefined",
                    role: reference.name.clone(),
                    mode: String::new(),
                    path: Some(file.path.clone()),
                    line: Some(reference.line),
                    actual: None,
                    expected: None,
                    affected: impact(&reference.name),
                });
            }
        }
    }
    let file_count = data.files.len();
    let component_count = data.files.iter().map(|file| file.components.len()).sum();
    let partial_count = data.files.iter().filter(|file| file.partial).count();
    let variable_count = code_names.len();
    Report {
        file_count,
        component_count,
        variable_count,
        partial_count,
        skipped: data.skipped,
        truncated: data.truncated,
        stacks: data.stacks,
        files: data.files,
        dependencies,
        findings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_components_routes_and_css_dependencies() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir(root.path().join("src")).unwrap();
        std::fs::write(root.path().join("src/App.tsx"),
            "import './styles.css';\nexport const App = ({ title }: { title: string }) => <Route path=\"/shop\"><Card className=\"card\" /></Route>;").unwrap();
        std::fs::write(root.path().join("src/styles.css"),
            ":root { --color-primary-500: var(--brand); --brand: #ff0000; } .card { color: var(--color-primary-500); gap: 16px; }").unwrap();
        let (_, snapshot) = scan(root.path(), Vec::new()).unwrap();
        let result = report(snapshot, &ColorData::seed());
        assert_eq!(result.component_count, 1);
        let app = &result.files[0];
        assert_eq!(app.components[0].uses, ["Card", "Route"]);
        assert_eq!(app.components[0].classes, ["card"]);
        assert_eq!(app.components[0].props, ["title"]);
        assert_eq!(app.routes[0].path, "/shop");
        assert_eq!(result.dependencies[0].to, "src/styles.css");
        let finding = result
            .findings
            .iter()
            .find(|item| item.kind == "different" && item.role == "--color-primary-500")
            .unwrap();
        assert_eq!(finding.affected, ["App · src/App.tsx"]);
    }
}
