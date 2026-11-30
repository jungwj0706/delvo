use crate::workspace::{error, Result};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rgb(pub [u8; 3]);

#[derive(Clone, Copy, Debug, serde::Serialize)]
pub struct Oklch {
    pub l: f64,
    pub c: f64,
    pub h: f64,
}

impl Rgb {
    pub fn parse(value: &str) -> Result<Self> {
        let value = value.trim();
        let hex = value.strip_prefix('#').unwrap_or(value);
        if matches!(hex.len(), 3 | 6) && hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            let expanded = if hex.len() == 3 {
                hex.chars().flat_map(|digit| [digit, digit]).collect()
            } else {
                hex.to_owned()
            };
            return Ok(Self(std::array::from_fn(|index| {
                u8::from_str_radix(&expanded[index * 2..index * 2 + 2], 16).unwrap()
            })));
        }
        let rgb = value
            .strip_prefix("rgb(")
            .and_then(|value| value.strip_suffix(')'))
            .unwrap_or(value);
        if let Ok(channels) = rgb
            .split(|ch: char| ch == ',' || ch.is_whitespace())
            .filter(|item| !item.is_empty())
            .map(str::parse::<u8>)
            .collect::<std::result::Result<Vec<_>, _>>()
        {
            if let Ok(channels) = channels.try_into() {
                return Ok(Self(channels));
            }
        }
        Err(error(
            "HEX 또는 RGB 형식으로 입력하세요. 예: #5278FF, 82, 120, 255",
        ))
    }

    pub fn hex(self) -> String {
        let Self([r, g, b]) = self;
        format!("#{r:02X}{g:02X}{b:02X}")
    }

    fn linear(self) -> [f64; 3] {
        self.0.map(|value| {
            let value = f64::from(value) / 255.0;
            if value <= 0.04045 {
                value / 12.92
            } else {
                ((value + 0.055) / 1.055).powf(2.4)
            }
        })
    }

    fn lab(self) -> [f64; 3] {
        let [r, g, b] = self.linear();
        let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b).cbrt();
        let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
        let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
        [
            0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
        ]
    }

    pub fn oklch(self) -> Oklch {
        let [l, a, b] = self.lab();
        let c = a.hypot(b);
        if c < 0.000_01 {
            Oklch {
                l: l.clamp(0.0, 1.0),
                c: 0.0,
                h: 0.0,
            }
        } else {
            Oklch {
                l: l.clamp(0.0, 1.0),
                c,
                h: b.atan2(a).to_degrees().rem_euclid(360.0),
            }
        }
    }

    pub fn hsl(self) -> [f64; 3] {
        let [r, g, b] = self.0.map(|value| f64::from(value) / 255.0);
        let max = r.max(g).max(b);
        let min = r.min(g).min(b);
        let delta = max - min;
        let lightness = (max + min) / 2.0;
        if delta == 0.0 {
            return [0.0, 0.0, lightness];
        }
        let hue = if max == r {
            (g - b) / delta
        } else if max == g {
            (b - r) / delta + 2.0
        } else {
            (r - g) / delta + 4.0
        };
        [
            (hue * 60.0).rem_euclid(360.0),
            delta / (1.0 - (2.0 * lightness - 1.0).abs()),
            lightness,
        ]
    }

    pub fn luminance(self) -> f64 {
        let [r, g, b] = self.linear();
        0.2126 * r + 0.7152 * g + 0.0722 * b
    }

    pub fn contrast(self, background: Self) -> f64 {
        let a = self.luminance();
        let b = background.luminance();
        (a.max(b) + 0.05) / (a.min(b) + 0.05)
    }

    pub fn delta(self, other: Self) -> f64 {
        let a = self.lab();
        let b = other.lab();
        a.into_iter()
            .zip(b)
            .map(|(a, b)| (a - b).powi(2))
            .sum::<f64>()
            .sqrt()
    }

    pub fn mix(self, other: Self, amount: f64) -> Self {
        Self(std::array::from_fn(|index| {
            let a = f64::from(self.0[index]);
            (a + (f64::from(other.0[index]) - a) * amount).round() as u8
        }))
    }
}

impl Oklch {
    fn linear(self, chroma: f64) -> [f64; 3] {
        let angle = self.h.to_radians();
        let a = chroma * angle.cos();
        let b = chroma * angle.sin();
        let l = (self.l + 0.3963377774 * a + 0.2158037573 * b).powi(3);
        let m = (self.l - 0.1055613458 * a - 0.0638541728 * b).powi(3);
        let s = (self.l - 0.0894841775 * a - 1.2914855480 * b).powi(3);
        [
            4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
        ]
    }

    pub fn rgb(self) -> Rgb {
        self.rgb_with_gamut_mapping().0
    }

    pub fn rgb_with_gamut_mapping(self) -> (Rgb, bool) {
        let in_gamut = |values: [f64; 3]| {
            values
                .into_iter()
                .all(|value| (-1e-7..=1.000_000_1).contains(&value))
        };
        let original = self.linear(self.c);
        let gamut_mapped = !in_gamut(original);
        let linear = if gamut_mapped {
            let (mut low, mut high) = (0.0, self.c);
            for _ in 0..22 {
                let middle = (low + high) / 2.0;
                if in_gamut(self.linear(middle)) {
                    low = middle;
                } else {
                    high = middle;
                }
            }
            self.linear(low)
        } else {
            original
        };
        let rgb = Rgb(linear.map(|value| {
            let value = value.clamp(0.0, 1.0);
            let encoded = if value <= 0.0031308 {
                value * 12.92
            } else {
                1.055 * value.powf(1.0 / 2.4) - 0.055
            };
            (encoded * 255.0).round() as u8
        }));
        (rgb, gamut_mapped)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_srgb_and_calculates_contrast() {
        for input in [
            "#fff",
            "#000",
            "#5278ff",
            "#ff0000",
            "#00ff00",
            "#0000ff",
            "12, 83, 229",
        ] {
            let color = Rgb::parse(input).unwrap();
            assert_eq!(color.oklch().rgb(), color);
        }
        assert_eq!(Rgb([0; 3]).contrast(Rgb([255; 3])), 21.0);
        assert!(Rgb::parse("#aéab").is_err());
        assert!(Rgb::parse("260, 1, 0").is_err());
    }
}
