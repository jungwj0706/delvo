mod analysis;
mod layout;

pub use analysis::{analyze, reach_from, Report};
pub use layout::{arrange, Layout};

use crate::{
    assets::Asset,
    workspace::{error, Result},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

pub const WIDTH: f64 = 156.0;
pub const HEIGHT: f64 = 142.0;
pub const MAX_SCREENS: usize = 200;
pub const MAX_LINKS: usize = 500;
const LIMIT: f64 = 1_000_000.0;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Flow {
    pub screens: Vec<Screen>,
    pub edges: Vec<Edge>,
    pub start: Option<Uuid>,
    pub revision: u64,
    pub report: Option<Report>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Screen {
    pub id: Uuid,
    pub name: String,
    pub asset_id: Option<Uuid>,
    pub kind: Kind,
    pub group: String,
    pub x: f64,
    pub y: f64,
    pub pinned: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Page,
    Auth,
    Main,
    Account,
    Settings,
    Modal,
    Onboarding,
    End,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Edge {
    pub id: Uuid,
    pub source: Uuid,
    pub target: Uuid,
    pub action: String,
    pub condition: String,
    pub kind: EdgeKind,
    pub cost: u32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EdgeKind {
    Navigate,
    Back,
    Modal,
    Conditional,
}

#[derive(Deserialize)]
pub struct Edit {
    pub screens: Vec<Screen>,
    pub edges: Vec<Edge>,
    pub start: Option<Uuid>,
}

impl Flow {
    pub fn add_assets(&mut self, assets: &[Asset]) -> Result<()> {
        let new: Vec<_> = assets
            .iter()
            .filter(|asset| {
                !self
                    .screens
                    .iter()
                    .any(|screen| screen.asset_id == Some(asset.id))
            })
            .collect();
        if self.screens.len() + new.len() > MAX_SCREENS {
            return Err(error("플로우에 화면을 최대 200개까지 추가할 수 있습니다."));
        }
        let base_y = self
            .screens
            .iter()
            .map(|screen| screen.y)
            .reduce(f64::max)
            .map_or(42.0, |value| value + 174.0);
        for (index, asset) in new.into_iter().enumerate() {
            let name = std::path::Path::new(&asset.name)
                .file_stem()
                .and_then(|name| name.to_str())
                .unwrap_or(&asset.name);
            self.screens.push(Screen {
                id: Uuid::new_v4(),
                name: name.chars().take(100).collect(),
                asset_id: Some(asset.id),
                kind: Kind::Page,
                group: String::new(),
                pinned: false,
                x: 30.0 + (index % 4) as f64 * 212.0,
                y: (base_y + (index / 4) as f64 * 176.0).min(LIMIT),
            });
        }
        self.invalidate();
        Ok(())
    }

    pub fn invalidate(&mut self) {
        self.revision += 1;
        self.report = None;
    }

    pub fn check_revision(&self, expected: u64) -> Result<()> {
        if self.revision != expected {
            return Err(error(
                "플로우 데이터가 변경되었습니다. 프로젝트를 다시 열어 주세요.",
            ));
        }
        Ok(())
    }

    pub fn replace(&mut self, connection: &Connection, edit: Edit) -> Result<()> {
        if edit.screens.len() > MAX_SCREENS || edit.edges.len() > MAX_LINKS {
            return Err(error("화면 200개와 연결 500개까지 저장할 수 있습니다."));
        }
        let mut ids = HashSet::new();
        let mut screens = edit.screens;
        for screen in &mut screens {
            screen.name = screen.name.trim().to_owned();
            screen.group = screen.group.trim().to_owned();
            if !ids.insert(screen.id)
                || screen.name.is_empty()
                || screen.name.chars().count() > 100
                || screen.group.chars().count() > 32
                || !(-LIMIT..=LIMIT).contains(&screen.x)
                || !(-LIMIT..=LIMIT).contains(&screen.y)
            {
                return Err(error("화면 이름 또는 위치 값이 올바르지 않습니다."));
            }
            if let Some(asset) = screen.asset_id {
                let asset_exists = connection
                    .query_row(
                        "SELECT 1 FROM assets WHERE id=?1",
                        [asset.to_string()],
                        |row| row.get::<_, u32>(0),
                    )
                    .optional()?;
                if asset_exists.is_none() {
                    return Err(error("프로젝트에서 화면 이미지를 찾을 수 없습니다."));
                }
            }
        }
        if edit.start.is_some_and(|start| !ids.contains(&start)) {
            return Err(error("시작 화면을 찾을 수 없습니다."));
        }
        let mut edge_ids = HashSet::new();
        let mut edges = edit.edges;
        for edge in &mut edges {
            edge.action = edge.action.trim().to_owned();
            edge.condition = edge.condition.trim().to_owned();
            if !edge_ids.insert(edge.id)
                || !ids.contains(&edge.source)
                || !ids.contains(&edge.target)
                || !(1..=100).contains(&edge.cost)
                || edge.action.chars().count() > 80
                || edge.condition.chars().count() > 160
            {
                return Err(error("연결 속성 또는 이동 비용이 올바르지 않습니다."));
            }
        }
        self.screens = screens;
        self.edges = edges;
        self.start = edit.start;
        self.invalidate();
        Ok(())
    }

    pub fn seed(&mut self, assets: &[Asset]) -> Result<()> {
        self.add_assets(&assets[..6])?;
        let data = [
            (60., 163., Kind::Auth, "인증"),
            (251., 37., Kind::Auth, "인증"),
            (251., 251., Kind::Main, "메인"),
            (538., 37., Kind::Account, "계정"),
            (538., 251., Kind::Settings, "설정"),
            (30., 315., Kind::End, "도움말"),
        ];
        for (screen, (x, y, kind, group)) in self.screens.iter_mut().zip(data) {
            screen.x = x;
            screen.y = y;
            screen.kind = kind;
            screen.group = group.into();
        }
        self.start = Some(self.screens[0].id);
        self.edges = [
            (0, 1, "가입", "", EdgeKind::Navigate),
            (0, 2, "로그인", "인증 성공 시", EdgeKind::Conditional),
            (1, 2, "가입 완료", "", EdgeKind::Navigate),
            (2, 3, "프로필", "", EdgeKind::Navigate),
            (2, 4, "설정", "", EdgeKind::Navigate),
            (4, 2, "닫기", "", EdgeKind::Back),
        ]
        .into_iter()
        .map(|(source, target, action, condition, kind)| Edge {
            id: Uuid::new_v4(),
            source: self.screens[source].id,
            target: self.screens[target].id,
            action: action.into(),
            condition: condition.into(),
            kind,
            cost: 1,
        })
        .collect();
        self.report = Some(analyze(self));
        Ok(())
    }
}

pub fn add_existing(connection: &Connection, flow: &mut Flow, id: Uuid) -> Result<Uuid> {
    if let Some(screen) = flow
        .screens
        .iter()
        .find(|screen| screen.asset_id == Some(id))
    {
        return Ok(screen.id);
    }
    let id_string = id.to_string();
    let asset = connection.query_row(
        "SELECT name, mime, length(bytes), width, height FROM assets WHERE id=?1",
        params![id_string],
        |row| {
            Ok(Asset {
                id,
                name: row.get(0)?,
                mime: row.get(1)?,
                size: row.get(2)?,
                width: row.get(3)?,
                height: row.get(4)?,
            })
        },
    )?;
    flow.add_assets(&[asset])?;
    Ok(flow.screens.last().unwrap().id)
}
