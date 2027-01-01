use super::flight;

#[test]
fn routes_six_clients_by_header_in_both_directions() {
    for (label, source) in [
        ("Grok", "grok"),
        ("Cursor", "cursor"),
        ("Qoder", "qoder"),
        ("Qoder CN", "qoder-cn"),
        ("Antigravity", "antigravity"),
    ] {
        let out = format!("1798806000\n[项目] Codex\n{label}\n消息");
        let back = format!("1798806000\n[项目] {label}\nCodex\n回复");
        let out = flight(out.as_bytes()).unwrap();
        let back = flight(back.as_bytes()).unwrap();
        assert_eq!(out.from, "codex");
        assert_eq!(out.to, source);
        assert_eq!(back.from, source);
        assert_eq!(back.to, "codex");
        assert_eq!(out.lane, back.lane);
    }
    let pair = flight(b"1798806000\nQoder\nQoder CN\nmessage").unwrap();
    assert_eq!(pair.from, "qoder");
    assert_eq!(pair.to, "qoder-cn");
}

#[test]
fn ignores_body_and_project_names_and_rejects_ambiguous_endpoints() {
    let packet = b"1798806000\n[Codex] Cursor\nGrok\nQoder CN\nCodex";
    let route = flight(packet).unwrap();
    assert_eq!(route.from, "cursor");
    assert_eq!(route.to, "grok");
    for invalid in [
        "1798806000\n[Codex] 未知成员\nCursor\nCodex",
        "1798806000\nCursor\n项目成员\nGrok",
        "1798806000\n[Cursor] Grok\nGrok\nCodex",
        "1798806000\n工单后台\n项目成员\nCodex\nGrok",
        "1798806000\nNotCodex\nCursor\nGrok",
        "not-a-timestamp\nCodex\nGrok\nmsg",
        "1798806000\nCodex",
    ] {
        assert!(flight(invalid.as_bytes()).is_none(), "{invalid:?}");
    }
}
