use super::{ComponentInfo, Definition, FileInfo, Reference, RouteInfo, StyleRule};
use crate::workspace::{error, Result};
use std::collections::BTreeSet;
use tree_sitter::{Language, Node, Parser, Tree};

pub struct Parsers {
    js: Parser,
    ts: Parser,
    tsx: Parser,
    css: Parser,
}

impl Parsers {
    pub fn new() -> Result<Self> {
        fn parser(language: Language) -> Result<Parser> {
            let mut parser = Parser::new();
            parser
                .set_language(&language)
                .map_err(|failure| error(failure.to_string()))?;
            Ok(parser)
        }
        Ok(Self {
            js: parser(tree_sitter_javascript::LANGUAGE.into())?,
            ts: parser(tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into())?,
            tsx: parser(tree_sitter_typescript::LANGUAGE_TSX.into())?,
            css: parser(tree_sitter_css::LANGUAGE.into())?,
        })
    }

    pub fn file(&mut self, name: String, extension: &str, source: &str) -> Result<FileInfo> {
        let (parser, style) = match extension {
            "jsx" | "js" | "mjs" | "cjs" => (&mut self.js, false),
            "ts" => (&mut self.ts, false),
            "tsx" => (&mut self.tsx, false),
            "css" | "scss" => (&mut self.css, true),
            _ => return Err(error("지원하지 않는 소스 형식입니다.")),
        };
        let tree = parser
            .parse(source, None)
            .ok_or_else(|| error("파일을 구문 분석할 수 없습니다."))?;
        let mut file = FileInfo {
            path: name,
            partial: tree.root_node().has_error(),
            ..FileInfo::default()
        };
        if style {
            css(&mut file, &tree, source);
        } else {
            javascript(&mut file, &tree, source);
        }
        Ok(file)
    }
}

fn walk<'tree>(root: Node<'tree>, mut visit: impl FnMut(Node<'tree>)) {
    let mut cursor = root.walk();
    loop {
        visit(cursor.node());
        if cursor.goto_first_child() {
            continue;
        }
        while !cursor.goto_next_sibling() {
            if cursor.node() == root || !cursor.goto_parent() || cursor.node() == root {
                return;
            }
        }
    }
}

fn text<'src>(node: Node<'_>, source: &'src str) -> &'src str {
    node.utf8_text(source.as_bytes()).unwrap_or("")
}

fn name(node: Node<'_>, source: &str) -> Option<String> {
    let value = text(node, source);
    if value.len() > 180 || !value.chars().next().is_some_and(char::is_uppercase) {
        return None;
    }
    Some(value.to_owned())
}

fn literal(node: Node<'_>, source: &str) -> Option<String> {
    let value = text(node, source);
    if value.len() > 600 {
        return None;
    }
    let quote = value.chars().next()?;
    if !matches!(quote, '"' | '\'') || !value.ends_with(quote) {
        return None;
    }
    Some(value[1..value.len() - 1].to_owned())
}

fn line(node: Node<'_>) -> usize {
    node.start_position().row + 1
}

fn jsx_name<'src>(node: Node<'_>, source: &'src str) -> Option<&'src str> {
    if !matches!(
        node.kind(),
        "jsx_opening_element" | "jsx_self_closing_element"
    ) {
        return None;
    }
    node.child_by_field_name("name")
        .map(|node| text(node, source))
}

fn component_body(node: Node<'_>, source: &str) -> Option<String> {
    let id = node
        .child_by_field_name("name")
        .and_then(|node| name(node, source))?;
    let value = node.child_by_field_name(if node.kind() == "variable_declarator" {
        "value"
    } else {
        "body"
    })?;
    let mut jsx = false;
    walk(value, |candidate| {
        if jsx_name(candidate, source).is_some() {
            jsx = true;
        }
    });
    jsx.then_some(id)
}

fn javascript(file: &mut FileInfo, tree: &Tree, source: &str) {
    let mut imports = BTreeSet::new();
    let mut components = BTreeSet::new();
    walk(tree.root_node(), |node| match node.kind() {
        "import_statement" | "export_statement" => {
            if let Some(value) = node
                .child_by_field_name("source")
                .and_then(|node| literal(node, source))
            {
                if imports.len() < 160 {
                    imports.insert(value);
                }
            }
        }
        "function_declaration" | "class_declaration" | "variable_declarator"
            if file.components.len() < 80 =>
        {
            if let Some(id) = component_body(node, source) {
                if components.insert(id.clone()) {
                    let mut uses = BTreeSet::new();
                    let mut classes = BTreeSet::new();
                    let mut props = BTreeSet::new();
                    walk(node, |child| {
                        if let Some(tag) = jsx_name(child, source)
                            .filter(|tag| tag.chars().next().is_some_and(char::is_uppercase))
                        {
                            if uses.len() < 60 && tag.len() <= 60 {
                                uses.insert(tag.to_owned());
                            }
                        }
                        if child.kind() == "jsx_attribute" {
                            let attr = child.named_child(0).map(|node| text(node, source));
                            if attr == Some("className") {
                                if let Some(value) =
                                    child.named_child(1).and_then(|node| literal(node, source))
                                {
                                    classes.extend(
                                        value
                                            .split_whitespace()
                                            .take(24)
                                            .filter(|item| item.len() <= 80)
                                            .map(str::to_owned),
                                    );
                                }
                            }
                        }
                        if matches!(
                            child.kind(),
                            "shorthand_property_identifier_pattern" | "pair_pattern"
                        ) && props.len() < 35
                            && ancestor(child, |node| {
                                matches!(
                                    node.kind(),
                                    "formal_parameters"
                                        | "required_parameter"
                                        | "optional_parameter"
                                )
                            })
                            .is_some()
                        {
                            let key = if child.kind() == "pair_pattern" {
                                child.child_by_field_name("key").unwrap_or(child)
                            } else {
                                child
                            };
                            let key = text(key, source);
                            if key.len() < 48 {
                                props.insert(key.to_owned());
                            }
                        }
                    });
                    file.components.push(ComponentInfo {
                        name: id,
                        line: line(node),
                        uses: uses.into_iter().collect(),
                        classes: classes.into_iter().take(60).collect(),
                        props: props.into_iter().collect(),
                    });
                }
            }
        }
        "jsx_attribute" if file.routes.len() < 80 => {
            if node
                .named_child(0)
                .is_some_and(|child| text(child, source) == "path")
                && node
                    .parent()
                    .and_then(|parent| jsx_name(parent, source))
                    .is_some_and(|tag| tag == "Route" || tag.ends_with(".Route"))
            {
                if let Some(path) = node.named_child(1).and_then(|child| literal(child, source)) {
                    file.routes.push(RouteInfo {
                        path,
                        line: line(node),
                    });
                }
            }
        }
        "pair" if file.routes.len() < 80 => {
            let key = node
                .child_by_field_name("key")
                .map(|key| text(key, source).trim_matches(['\'', '"']));
            if key == Some("path")
                && ancestor(node, |parent| {
                    parent.kind() == "call_expression"
                        && parent
                            .child_by_field_name("function")
                            .is_some_and(|function| {
                                let function =
                                    text(function, source).rsplit('.').next().unwrap_or("");
                                matches!(
                                    function,
                                    "createBrowserRouter" | "createHashRouter" | "useRoutes"
                                )
                            })
                })
                .is_some()
            {
                if let Some(path) = node
                    .child_by_field_name("value")
                    .and_then(|value| literal(value, source))
                {
                    file.routes.push(RouteInfo {
                        path,
                        line: line(node),
                    });
                }
            }
        }
        "string" | "template_string" if file.references.len() < 160 => {
            let raw = text(node, source);
            if raw.len() <= 1800 {
                references(raw).for_each(|name| {
                    file.references.push(Reference {
                        name,
                        line: line(node),
                    })
                });
            }
        }
        _ => {}
    });
    file.imports = imports.into_iter().collect();
}

fn ancestor<'tree>(
    node: Node<'tree>,
    matches: impl Fn(Node<'tree>) -> bool,
) -> Option<Node<'tree>> {
    let mut current = node.parent();
    while let Some(parent) = current {
        if matches(parent) {
            return current;
        }
        current = parent.parent();
    }
    None
}

fn css(file: &mut FileInfo, tree: &Tree, source: &str) {
    walk(tree.root_node(), |node| {
        if node.kind() == "import_statement" && file.imports.len() < 160 {
            if let Some(path) = node.named_child(0).and_then(|child| literal(child, source)) {
                file.imports.push(path);
            }
        }
        if node.kind() != "declaration" {
            return;
        }
        let raw = text(node, source).trim();
        let Some((property, value)) = raw.split_once(':') else {
            return;
        };
        let property = property.trim();
        let value = value
            .trim()
            .trim_end_matches(';')
            .trim()
            .trim_end_matches("!important")
            .trim();
        if value.len() > 240 {
            return;
        }
        let selector = ancestor(node, |candidate| candidate.kind() == "rule_set")
            .and_then(|rule| rule.named_child(0))
            .map_or("", |node| text(node, source))
            .trim();
        let context = ancestor(node, |candidate| candidate.kind() == "media_statement")
            .and_then(|media| media.named_child(0))
            .map_or("", |node| text(node, source))
            .trim();
        let mode = if selector.contains("[data-theme=\"dark\"]")
            || selector.contains("[data-theme='dark']")
            || selector.contains("[data-theme=dark]")
            || selector
                .split(|ch: char| {
                    ch.is_whitespace() || matches!(ch, ':' | ',' | '[' | '>' | '+' | '~')
                })
                .any(|part| part == ".dark")
            || context
                .split_whitespace()
                .collect::<String>()
                .contains("prefers-color-scheme:dark")
        {
            "dark"
        } else {
            "light"
        };
        if file.definitions.len() < 160 && is_variable(property) {
            file.definitions.push(Definition {
                name: property.into(),
                value: value.into(),
                line: line(node),
                mode: mode.into(),
            });
        }
        if file.references.len() < 160 {
            references(value).for_each(|name| {
                file.references.push(Reference {
                    name,
                    line: line(node),
                })
            });
        }
        if file.styles.len() < 80
            && [
                "display",
                "min-width",
                "max-width",
                "width",
                "padding",
                "padding-inline",
                "gap",
                "grid-template-columns",
                "flex-direction",
                "flex-wrap",
                "font-size",
                "container-type",
                "overflow",
            ]
            .contains(&property)
        {
            file.styles.push(StyleRule {
                property: property.into(),
                value: value.into(),
                line: line(node),
                selector: selector.chars().take(84).collect(),
                media: context.chars().take(84).collect(),
            });
        }
    });
}

fn is_variable(name: &str) -> bool {
    name.starts_with("--")
        && name.len() > 2
        && name.len() < 96
        && name[2..]
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

pub fn references(value: &str) -> impl Iterator<Item = String> + '_ {
    value.split("var(").skip(1).filter_map(|part| {
        let token = part
            .trim_start()
            .split(|ch: char| ch == ')' || ch == ',' || ch.is_whitespace())
            .next()?;
        is_variable(token).then(|| token.to_owned())
    })
}
