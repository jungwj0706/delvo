mod math;

use crate::workspace::{error, Result};
use math::{Oklch, Rgb};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;

pub fn hex_value(value: &str) -> Option<String> {
    Rgb::parse(value).ok().map(Rgb::hex)
}

pub const STEPS: [u16; 11] = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const LIGHTNESS: [f64; 11] = [
    0.97, 0.93, 0.87, 0.79, 0.70, 0.61, 0.53, 0.45, 0.37, 0.29, 0.22,
];
const ROLES: [&str; 10] = [
    "background",
    "surface",
    "surface-elevated",
    "text-primary",
    "text-secondary",
    "border",
    "primary",
    "success",
    "warning",
    "error",
];

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ColorData {
    pub groups: Vec<Group>,
    pub light_overrides: BTreeMap<String, String>,
    pub dark_overrides: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Group {
    pub id: String,
    pub name: String,
    pub seed: String,
    pub scale: BTreeMap<u16, String>,
    pub locks: BTreeMap<u16, String>,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Light,
    Dark,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Change {
    Generate {
        id: String,
        input: String,
    },
    Add {
        name: String,
        input: String,
    },
    Lock {
        id: String,
        step: u16,
        input: Option<String>,
    },
    Semantic {
        mode: Mode,
        role: String,
        input: Option<String>,
    },
}

impl Group {
    fn new(id: &str, name: &str, seed: Rgb) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            seed: seed.hex(),
            scale: scale(seed, &BTreeMap::new()).unwrap(),
            locks: BTreeMap::new(),
        }
    }
}

impl ColorData {
    pub fn seed() -> Self {
        let groups = [
            ("primary", "기본", "#5278FF"),
            ("secondary", "보조", "#7259AE"),
            ("accent", "강조", "#088879"),
            ("neutral", "중립", "#737781"),
        ]
        .into_iter()
        .map(|(id, name, hex)| Group::new(id, name, Rgb::parse(hex).unwrap()))
        .collect();
        Self {
            groups,
            ..Self::default()
        }
    }

    pub fn change(&mut self, change: Change) -> Result<String> {
        match change {
            Change::Generate { id, input } => {
                let seed = Rgb::parse(&input)?;
                if self.groups.is_empty() && id == "primary" {
                    self.groups.push(Group::new("primary", "기본", seed));
                } else {
                    let group = self.group(&id)?;
                    group.scale = scale(seed, &group.locks)?;
                    group.seed = seed.hex();
                }
                Ok(format!("{} 색상 단계 11개를 생성했습니다.", seed.hex()))
            }
            Change::Add { name, input } => {
                let name = name.trim();
                if name.is_empty() || name.chars().count() > 24 || self.groups.len() >= 12 {
                    return Err(error(
                        "그룹은 최대 12개까지, 이름은 1~24자로 입력할 수 있습니다.",
                    ));
                }
                if self.groups.iter().any(|group| group.name == name) {
                    return Err(error("같은 이름의 색상 그룹이 이미 있습니다."));
                }
                let id = if self.groups.is_empty() {
                    "primary".into()
                } else {
                    match name {
                        "보조" => "secondary".into(),
                        "강조" => "accent".into(),
                        "중립" => "neutral".into(),
                        _ => format!("group-{}", self.groups.len()),
                    }
                };
                self.groups.push(Group::new(&id, name, Rgb::parse(&input)?));
                Ok(format!("{name} 색상 그룹을 추가했습니다."))
            }
            Change::Lock { id, step, input } => {
                if step == 500 || !STEPS.contains(&step) {
                    return Err(error("기준 색상은 브랜드 색상에서 변경할 수 있습니다."));
                }
                let group = self.group(&id)?;
                let mut locks = group.locks.clone();
                if let Some(input) = input {
                    locks.insert(step, Rgb::parse(&input)?.hex());
                } else {
                    locks.remove(&step);
                }
                group.scale = scale(Rgb::parse(&group.seed)?, &locks)?;
                group.locks = locks;
                Ok(format!("{step} 단계의 고정 색상을 갱신했습니다."))
            }
            Change::Semantic { mode, role, input } => {
                if !ROLES.contains(&role.as_str()) {
                    return Err(error("지원하지 않는 토큰입니다."));
                }
                let overrides = match mode {
                    Mode::Light => &mut self.light_overrides,
                    Mode::Dark => &mut self.dark_overrides,
                };
                if let Some(input) = input {
                    overrides.insert(role, Rgb::parse(&input)?.hex());
                } else {
                    overrides.remove(&role);
                }
                Ok("시맨틱 색상 토큰을 갱신했습니다.".into())
            }
        }
    }

    fn group(&mut self, id: &str) -> Result<&mut Group> {
        self.groups
            .iter_mut()
            .find(|group| group.id == id)
            .ok_or_else(|| error("색상 그룹을 찾을 수 없습니다."))
    }

    pub fn themes(&self) -> Themes {
        let primary = self.groups.iter().find(|group| group.id == "primary");
        let neutral = self.groups.iter().find(|group| group.id == "neutral");
        let pick = |group: Option<&Group>, step, fallback: &str| {
            group
                .and_then(|group| group.scale.get(&step))
                .cloned()
                .unwrap_or_else(|| fallback.to_owned())
        };
        let light_values = [
            pick(neutral, 50, "#FFFFFF"),
            pick(neutral, 100, "#F5F6F8"),
            "#FFFFFF".into(),
            pick(neutral, 950, "#24262B"),
            pick(neutral, 600, "#666C78"),
            pick(neutral, 200, "#E5E7EB"),
            pick(primary, 500, "#5278FF"),
            "#137542".into(),
            "#8C4C06".into(),
            "#BB2323".into(),
        ];
        let dark_values = [
            pick(neutral, 950, "#17191D"),
            pick(neutral, 900, "#24262B"),
            pick(neutral, 800, "#2D3036"),
            pick(neutral, 50, "#F5F6F8"),
            pick(neutral, 300, "#A5A8B0"),
            pick(neutral, 700, "#383B42"),
            pick(primary, 300, "#809AFF"),
            "#4ADE80".into(),
            "#FBBF24".into(),
            "#F87171".into(),
        ];
        let theme = |values, overrides: &BTreeMap<String, String>| -> BTreeMap<String, String> {
            ROLES
                .into_iter()
                .map(str::to_owned)
                .zip(values)
                .chain(overrides.clone())
                .collect()
        };
        Themes {
            light: theme(light_values, &self.light_overrides),
            dark: theme(dark_values, &self.dark_overrides),
        }
    }

    pub fn token_count(&self) -> usize {
        if self.groups.is_empty() {
            0
        } else {
            self.groups.len() * STEPS.len() + ROLES.len() * 2
        }
    }

    pub fn issues(&self) -> usize {
        if self.groups.is_empty() {
            return 0;
        }
        let themes = self.themes();
        [&themes.light, &themes.dark]
            .into_iter()
            .map(|mode| {
                ["text-primary", "text-secondary", "primary"]
                    .into_iter()
                    .filter(|role| {
                        let colors = (Rgb::parse(&mode[*role]), Rgb::parse(&mode["background"]));
                        matches!(colors, (Ok(fg), Ok(bg)) if fg.contrast(bg) < 4.5)
                    })
                    .count()
            })
            .sum()
    }
}

#[derive(Serialize)]
pub struct Themes {
    pub light: BTreeMap<String, String>,
    pub dark: BTreeMap<String, String>,
}

struct ScaleStep {
    hex: String,
    gamut_mapped: bool,
}

fn scale(seed: Rgb, locks: &BTreeMap<u16, String>) -> Result<BTreeMap<u16, String>> {
    Ok(scale_steps(seed, locks)?
        .into_iter()
        .map(|(step, color)| (step, color.hex))
        .collect())
}

fn scale_steps(seed: Rgb, locks: &BTreeMap<u16, String>) -> Result<BTreeMap<u16, ScaleStep>> {
    let base = seed.oklch();
    let mut anchors = vec![(0, (base.l + (1.0 - base.l) * 0.93).max(base.l))];
    for (index, step) in STEPS.into_iter().enumerate() {
        if step == 500 {
            anchors.push((index, base.l));
        } else if let Some(value) = locks.get(&step) {
            let lightness = Rgb::parse(value)?.oklch().l;
            if index == 0 {
                anchors[0].1 = lightness;
            } else {
                anchors.push((index, lightness));
            }
        }
    }
    if anchors
        .last()
        .is_some_and(|anchor| anchor.0 != STEPS.len() - 1)
    {
        anchors.push((STEPS.len() - 1, base.l * 0.35));
        if anchors[anchors.len() - 2].1 < base.l * 0.35 {
            let last_lightness = anchors[anchors.len() - 2].1;
            anchors.last_mut().unwrap().1 = last_lightness * 0.5;
        }
    }
    if anchors.windows(2).any(|pair| pair[0].1 + 1e-6 < pair[1].1) {
        return Err(error("고정 단계는 밝은 색에서 어두운 색 순서여야 합니다. 고정 색상이나 기준 색상을 조정하세요."));
    }
    let mut output = BTreeMap::new();
    for pair in anchors.windows(2) {
        let [(start, from), (end, to)] = [pair[0], pair[1]];
        for index in start..=end {
            let step = STEPS[index];
            let weight =
                (LIGHTNESS[start] - LIGHTNESS[index]) / (LIGHTNESS[start] - LIGHTNESS[end]);
            let l = from + weight * (to - from);
            let c = base.c * (1.0 - 0.50 * weight_from_center(index));
            let (hex, gamut_mapped) = if step == 500 {
                (seed.hex(), false)
            } else if let Some(locked) = locks.get(&step) {
                (locked.clone(), false)
            } else {
                let (rgb, gamut_mapped) = Oklch { l, c, ..base }.rgb_with_gamut_mapping();
                (rgb.hex(), gamut_mapped)
            };
            output.insert(step, ScaleStep { hex, gamut_mapped });
        }
    }
    Ok(output)
}

fn weight_from_center(index: usize) -> f64 {
    index.abs_diff(5) as f64 / 5.0
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorInfo {
    pub hex: String,
    pub rgb: [u8; 3],
    pub hsl: [f64; 3],
    pub oklch: Oklch,
    pub white_contrast: f64,
    pub black_contrast: f64,
}

fn describe(rgb: Rgb) -> ColorInfo {
    ColorInfo {
        hex: rgb.hex(),
        rgb: rgb.0,
        hsl: rgb.hsl(),
        oklch: rgb.oklch(),
        white_contrast: rgb.contrast(Rgb([255; 3])),
        black_contrast: rgb.contrast(Rgb([0; 3])),
    }
}

#[derive(Serialize)]
pub struct Harmony {
    name: &'static str,
    colors: Vec<String>,
}

#[derive(Serialize)]
pub struct ScaleComparison {
    step: u16,
    oklch: ColorInfo,
    rgb: ColorInfo,
    oklch_delta: f64,
    rgb_delta: f64,
    oklch_gamut_mapped: bool,
}

#[derive(Serialize)]
pub struct Inspection {
    info: ColorInfo,
    harmony: Vec<Harmony>,
    comparison: Vec<ScaleComparison>,
}

pub fn inspect(input: &str) -> Result<Inspection> {
    let rgb = Rgb::parse(input)?;
    let base = rgb.oklch();
    let harmony = [
        ("유사색", &[-30.0, 30.0][..]),
        ("보색", &[180.0]),
        ("삼각 조화", &[120.0, 240.0]),
        ("분할 보색", &[150.0, 210.0]),
    ]
    .into_iter()
    .map(|(name, angles)| Harmony {
        name,
        colors: angles
            .iter()
            .map(|angle| {
                Oklch {
                    h: (base.h + angle).rem_euclid(360.0),
                    c: base.c.max(0.1),
                    ..base
                }
                .rgb()
                .hex()
            })
            .collect(),
    })
    .collect();
    let mut previous = None;
    let comparison = scale_steps(rgb, &BTreeMap::new())?
        .into_iter()
        .enumerate()
        .map(|(index, (step, color))| {
            let perceptual = Rgb::parse(&color.hex).unwrap();
            let strength = weight_from_center(index) * if index < 5 { 0.93 } else { 0.65 };
            let baseline = rgb.mix(Rgb(if index < 5 { [255; 3] } else { [0; 3] }), strength);
            let (oklch_delta, rgb_delta) = previous.map_or((0.0, 0.0), |(a, b)| {
                (perceptual.delta(a), baseline.delta(b))
            });
            previous = Some((perceptual, baseline));
            ScaleComparison {
                step,
                oklch: describe(perceptual),
                rgb: describe(baseline),
                oklch_delta,
                rgb_delta,
                oklch_gamut_mapped: color.gamut_mapped,
            }
        })
        .collect();
    Ok(Inspection {
        info: describe(rgb),
        harmony,
        comparison,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    hex: String,
    ratio: f64,
    delta: f64,
    target: f64,
}
#[derive(Serialize)]
pub struct Contrast {
    foreground: ColorInfo,
    background: ColorInfo,
    ratio: f64,
    candidates: Vec<Candidate>,
}

pub fn contrast(foreground: &str, background: &str) -> Result<Contrast> {
    let foreground = Rgb::parse(foreground)?;
    let background = Rgb::parse(background)?;
    let ratio = foreground.contrast(background);
    let reference = foreground.oklch();
    let samples: Vec<_> = (0..=2048)
        .map(|step| {
            let l = step as f64 / 2048.0;
            let rgb = Oklch { l, ..reference }.rgb();
            (rgb, rgb.contrast(background), rgb.delta(foreground))
        })
        .collect();
    let mut candidates: Vec<Candidate> = Vec::new();
    for target in [4.5, 5.5, 7.0] {
        if ratio >= target {
            continue;
        }
        if let Some(&(rgb, ratio, delta)) = samples
            .iter()
            .filter(|(_, ratio, _)| *ratio >= target)
            .min_by(|a, b| a.2.total_cmp(&b.2))
        {
            let hex = rgb.hex();
            if candidates.iter().all(|candidate| candidate.hex != hex) {
                candidates.push(Candidate {
                    hex,
                    ratio,
                    delta,
                    target,
                });
            }
        }
    }
    Ok(Contrast {
        foreground: describe(foreground),
        background: describe(background),
        ratio,
        candidates,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Format {
    Css,
    Json,
    Tailwind,
}

#[derive(Deserialize)]
pub struct ExportOptions {
    format: Format,
    primary: bool,
    semantic: bool,
    other: bool,
}

#[derive(Serialize)]
pub struct Export {
    pub filename: String,
    pub content: String,
    pub count: usize,
}

pub fn export(data: &ColorData, options: ExportOptions) -> Result<Export> {
    let groups: Vec<_> = data
        .groups
        .iter()
        .filter(|group| {
            if group.id == "primary" {
                options.primary
            } else {
                options.other
            }
        })
        .collect();
    let themes = options.semantic.then(|| data.themes());
    let count = groups.iter().map(|group| group.scale.len()).sum::<usize>()
        + themes.as_ref().map_or(0, |_| ROLES.len() * 2);
    let (filename, content) = match options.format {
        Format::Json => {
            let token = |value: &str| -> Result<Value> {
                let components = Rgb::parse(value)?
                    .0
                    .map(|channel| f64::from(channel) / 255.0);
                Ok(
                    json!({ "$type": "color", "$value": { "colorSpace": "srgb", "components": components, "hex": value } }),
                )
            };
            let mut colors = Map::new();
            for group in groups {
                let values = group
                    .scale
                    .iter()
                    .map(|(step, hex)| Ok((step.to_string(), token(hex)?)))
                    .collect::<Result<Map<_, _>>>()?;
                colors.insert(group.id.clone(), Value::Object(values));
            }
            if let Some(themes) = themes {
                let theme = |values: BTreeMap<String, String>| -> Result<Map<String, Value>> {
                    values
                        .into_iter()
                        .map(|(role, value)| Ok((role, token(&value)?)))
                        .collect()
                };
                colors.insert(
                    "semantic".into(),
                    json!({ "light": theme(themes.light)?, "dark": theme(themes.dark)? }),
                );
            }
            (
                "tokens.json",
                format!(
                    "{}\n",
                    serde_json::to_string_pretty(&json!({ "color": colors }))?
                ),
            )
        }
        Format::Css | Format::Tailwind => {
            let tailwind = matches!(options.format, Format::Tailwind);
            let mut css = String::from(if tailwind { "@theme {\n" } else { ":root {\n" });
            for group in groups {
                for (step, hex) in &group.scale {
                    css.push_str(&format!(
                        "  --color-{}-{step}: {};\n",
                        group.id,
                        hex.to_ascii_lowercase()
                    ));
                }
            }
            if let Some(themes) = themes {
                for (role, hex) in themes.light {
                    css.push_str(&format!(
                        "  --color-{role}: {};\n",
                        hex.to_ascii_lowercase()
                    ));
                }
                css.push_str("}\n\n[data-theme=\"dark\"] {\n");
                for (role, hex) in themes.dark {
                    css.push_str(&format!(
                        "  --color-{role}: {};\n",
                        hex.to_ascii_lowercase()
                    ));
                }
            }
            css.push_str("}\n");
            (if tailwind { "theme.css" } else { "tokens.css" }, css)
        }
    };
    Ok(Export {
        filename: filename.into(),
        content,
        count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scales_preserve_seed_for_extreme_colors() {
        for hex in ["#5278ff", "#ff0000", "#05fd95", "#ffffff", "#000000"] {
            let rgb = Rgb::parse(hex).unwrap();
            let palette = scale(rgb, &BTreeMap::new()).unwrap();
            assert_eq!(palette.len(), 11);
            assert_eq!(palette[&500], rgb.hex());
            assert!(palette
                .values()
                .map(|hex| Rgb::parse(hex).unwrap().oklch().l)
                .collect::<Vec<_>>()
                .windows(2)
                .all(|pair| pair[0] + 0.002 >= pair[1]));
        }
    }

    #[test]
    fn scale_comparison_reports_gamut_mapping_before_conversion() {
        let saturated = inspect("#ff0000").unwrap();
        assert_eq!(saturated.comparison.len(), 11);
        assert!(saturated
            .comparison
            .iter()
            .any(|row| row.oklch_gamut_mapped));
        assert!(
            !saturated
                .comparison
                .iter()
                .find(|row| row.step == 500)
                .unwrap()
                .oklch_gamut_mapped
        );

        let neutral = inspect("#808080").unwrap();
        assert!(neutral.comparison.iter().all(|row| !row.oklch_gamut_mapped));
    }

    #[test]
    fn contrast_candidates_meet_targets_and_preserve_the_nearest_color() {
        let result = contrast("#5278ff", "#fff").unwrap();
        assert!(result.ratio < 4.5);
        assert!(!result.candidates.is_empty());
        assert!(result
            .candidates
            .iter()
            .all(|candidate| candidate.ratio >= candidate.target));
        assert!(result
            .candidates
            .windows(2)
            .all(|pair| pair[0].delta <= pair[1].delta));
    }
}
