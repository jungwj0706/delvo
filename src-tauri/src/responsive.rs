use crate::{
    color::Export,
    workspace::{error, Result},
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Align {
    Start,
    Center,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    width: u32,
    container: u32,
    padding: u32,
    gap: u32,
    inner: u32,
    columns: u32,
    font: u32,
    minimum_card: u32,
    align: Align,
    visible: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rules {
    pub stops: [Rule; 3],
    pub optimized: bool,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            optimized: false,
            stops: [
                Rule {
                    width: 390,
                    container: 390,
                    padding: 18,
                    gap: 14,
                    inner: 14,
                    columns: 2,
                    font: 15,
                    minimum_card: 180,
                    align: Align::Center,
                    visible: false,
                },
                Rule {
                    width: 768,
                    container: 720,
                    padding: 24,
                    gap: 18,
                    inner: 16,
                    columns: 3,
                    font: 16,
                    minimum_card: 180,
                    align: Align::Center,
                    visible: true,
                },
                Rule {
                    width: 1280,
                    container: 1152,
                    padding: 32,
                    gap: 24,
                    inner: 22,
                    columns: 4,
                    font: 18,
                    minimum_card: 220,
                    align: Align::Center,
                    visible: true,
                },
            ],
        }
    }
}

impl Rules {
    pub fn validate(&self) -> Result<()> {
        if !self
            .stops
            .windows(2)
            .all(|pair| pair[0].width < pair[1].width)
            || self.stops.iter().any(|stop| {
                !(240..=4096).contains(&stop.width)
                    || !(96..=4096).contains(&stop.container)
                    || stop.padding > 256
                    || stop.gap > 128
                    || stop.inner > 96
                    || !(1..=8).contains(&stop.columns)
                    || !(9..=56).contains(&stop.font)
                    || !(64..=1200).contains(&stop.minimum_card)
            })
        {
            return Err(error("브레이크포인트는 240–4096px 범위에서 모바일, 태블릿, 데스크톱 순으로 입력하세요. 나머지 규칙의 입력 범위도 확인하세요."));
        }
        Ok(())
    }

    fn evaluate(&self, viewport: u32) -> Sample {
        let width = f64::from(viewport);
        let [mobile, tablet, desktop] = &self.stops;
        let [a, b] = if viewport < tablet.width {
            [mobile, tablet]
        } else {
            [tablet, desktop]
        };
        let weight = ((width - f64::from(a.width)) / f64::from(b.width - a.width)).clamp(0.0, 1.0);
        let interpolate = |a, b| f64::from(a) + (f64::from(b) - f64::from(a)) * weight;
        let active = if viewport >= desktop.width {
            desktop
        } else if viewport >= tablet.width {
            tablet
        } else {
            mobile
        };
        let strip = interpolate(a.container, b.container).min(width);
        let mut padding = interpolate(a.padding, b.padding);
        let gap = interpolate(a.gap, b.gap);
        let mut inner = interpolate(a.inner, b.inner);
        let mut minimum_card = interpolate(a.minimum_card, b.minimum_card);
        let mut columns = active.columns;
        if self.optimized {
            padding = padding.min((strip - 64.0) / 2.0).max(0.0);
            let available = strip - 2.0 * padding;
            minimum_card = minimum_card.min(available);
            columns = (1..=columns)
                .rev()
                .find(|&count| {
                    f64::from(count) * minimum_card + f64::from(count - 1) * gap <= available + 1e-7
                })
                .unwrap_or(1);
        }
        let available = (strip - 2.0 * padding).max(0.0);
        let grid_width = (available - f64::from(columns - 1) * gap).max(0.0);
        let track = grid_width / f64::from(columns);
        let card = track.max(minimum_card);
        if self.optimized {
            inner = inner.min((card - 36.0).max(0.0) / 2.0);
        }
        let end = if columns == 1 {
            card
        } else {
            f64::from(columns - 1) * (track + gap) + card
        };
        let overflow = end + 2.0 * padding > strip + 0.001;
        let overlaps = if card > track + gap + 0.001 {
            columns - 1
        } else {
            0
        };
        let violations = u32::from(overflow)
            + overlaps
            + u32::from(track + 0.001 < minimum_card)
            + u32::from(2.0 * inner + 36.0 > card + 0.001);
        Sample {
            viewport,
            container: strip,
            padding,
            gap,
            inner,
            columns,
            font: interpolate(a.font, b.font),
            minimum_card,
            align: active.align,
            visible: active.visible,
            track,
            card,
            overflow,
            overlaps,
            violations,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    viewport: u32,
    container: f64,
    padding: f64,
    gap: f64,
    inner: f64,
    columns: u32,
    font: f64,
    minimum_card: f64,
    align: Align,
    visible: bool,
    track: f64,
    card: f64,
    overflow: bool,
    overlaps: u32,
    violations: u32,
}

#[derive(Serialize)]
pub struct Evaluation {
    pub current: Sample,
    pub proposed: Sample,
    pub comparisons: Vec<Comparison>,
}
#[derive(Serialize)]
pub struct Comparison {
    pub before: Sample,
    pub after: Sample,
}

pub fn evaluate(rules: &Rules, viewport: u32) -> Result<Evaluation> {
    rules.validate()?;
    if !(240..=4096).contains(&viewport) {
        return Err(error("미리보기 너비를 240–4096px 범위에서 입력하세요."));
    }
    let proposed = Rules {
        optimized: true,
        ..rules.clone()
    };
    let widths = rules
        .stops
        .iter()
        .map(|stop| stop.width)
        .collect::<Vec<_>>();
    Ok(Evaluation {
        current: rules.evaluate(viewport),
        proposed: proposed.evaluate(viewport),
        comparisons: widths
            .into_iter()
            .map(|width| Comparison {
                before: rules.evaluate(width),
                after: proposed.evaluate(width),
            })
            .collect(),
    })
}

fn clamp(a: u32, b: u32, start: u32, end: u32) -> String {
    let slope = (f64::from(b) - f64::from(a)) / f64::from(end - start);
    let intercept = f64::from(a) - slope * f64::from(start);
    if a == b {
        return format!("{a}px");
    }
    format!(
        "clamp({}px, calc({intercept:.5}px {} {:.5}vw), {}px)",
        a.min(b),
        if slope < 0.0 { "-" } else { "+" },
        (slope * 100.0).abs(),
        a.max(b)
    )
}

pub fn export(rules: &Rules) -> Result<Export> {
    rules.validate()?;
    let [mobile, tablet, desktop] = &rules.stops;
    let fluid = |a: &Rule, b: &Rule| {
        [
            ("container", a.container, b.container),
            ("padding", a.padding, b.padding),
            ("gap", a.gap, b.gap),
            ("inner", a.inner, b.inner),
            ("font", a.font, b.font),
            ("minimum-card", a.minimum_card, b.minimum_card),
        ]
        .into_iter()
        .map(|(name, from, to)| {
            format!("  --delvo-{name}: {};\n", clamp(from, to, a.width, b.width))
        })
        .collect::<String>()
    };
    let discrete = |rule: &Rule| {
        let align = if matches!(rule.align, Align::Center) {
            "auto"
        } else {
            "0"
        };
        let metadata = if rule.visible { "block" } else { "none" };
        format!(
            "  --delvo-columns: {};\n  --delvo-align: {align};\n  --delvo-meta: {metadata};\n",
            rule.columns
        )
    };
    let mut css = format!(
        ".delvo-layout {{\n{}{}",
        fluid(mobile, tablet),
        discrete(mobile)
    );
    css.push_str("  box-sizing: border-box;\n  max-inline-size: min(100%, var(--delvo-container));\n  margin-inline: var(--delvo-align);\n  font-size: var(--delvo-font);\n");
    css.push_str(if rules.optimized {
        "  padding-inline: min(var(--delvo-padding), max(0px, (min(100%, var(--delvo-container)) - 64px) / 2));\n}\n"
    } else {
        "  padding-inline: var(--delvo-padding);\n}\n"
    });
    css.push_str("\n.delvo-layout__grid {\n  display: grid;\n  gap: var(--delvo-gap);\n");
    if rules.optimized {
        css.push_str("  grid-template-columns: repeat(auto-fill, minmax(min(100%, max(var(--delvo-minimum-card), (100% - (var(--delvo-columns) - 1) * var(--delvo-gap)) / var(--delvo-columns))), 1fr));\n}\n");
        css.push_str("\n.delvo-layout__card {\n  padding: min(var(--delvo-inner), max(0px, (100% - 36px) / 2));\n}\n");
    } else {
        css.push_str("  grid-template-columns: repeat(var(--delvo-columns), minmax(0, 1fr));\n}\n");
        css.push_str("\n.delvo-layout__card {\n  min-inline-size: var(--delvo-minimum-card);\n  padding: var(--delvo-inner);\n}\n");
    }
    css.push_str("\n.delvo-layout__meta { display: var(--delvo-meta); }\n");
    let indent = |rules: String| {
        rules
            .lines()
            .map(|line| format!("  {line}\n"))
            .collect::<String>()
    };
    css.push_str(&format!(
        "\n@media (min-width: {}px) {{\n  .delvo-layout {{\n{}{}  }}\n}}\n",
        tablet.width,
        indent(fluid(tablet, desktop)),
        indent(discrete(tablet))
    ));
    css.push_str(&format!(
        "\n@media (min-width: {}px) {{\n  .delvo-layout {{\n{}  }}\n}}\n",
        desktop.width,
        indent(discrete(desktop))
    ));
    Ok(Export {
        filename: "responsive.css".into(),
        content: css,
        count: 3,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interpolates_and_removes_default_mobile_overflow() {
        let rules = Rules::default();
        let result = evaluate(&rules, 579).unwrap();
        assert!((result.current.padding - 21.0).abs() < 1e-6);
        assert_eq!(result.current.columns, 2);
        assert!(result.comparisons[0].before.overflow);
        for width in (240..=4096).step_by(11) {
            let result = evaluate(&rules, width).unwrap();
            assert_eq!(result.proposed.violations, 0, "width {width}");
        }
        assert!(export(&rules).unwrap().content.contains("clamp("));
    }
}
