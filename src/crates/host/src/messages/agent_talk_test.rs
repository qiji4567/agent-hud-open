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

#[test]
fn routes_every_directed_pair() {
    let names = [
        "Codex",
        "Cursor",
        "Grok",
        "Qoder",
        "Qoder CN",
        "Antigravity",
    ];
    let canonical = [
        "codex",
        "cursor",
        "grok",
        "qoder",
        "qoder-cn",
        "antigravity",
    ];
    let mut cross = 0usize;
    for i in 0..names.len() {
        for j in 0..names.len() {
            let request = format!("1700000000\n[项目]{}\n[项目]{}\n正文", names[i], names[j]);
            let outcome = flight(request.as_bytes());
            if i == j {
                assert!(outcome.is_none(), "same endpoint must not fly");
                continue;
            }
            let f = outcome.expect("cross pair must fly");
            assert_eq!(f.from, canonical[i]);
            assert_eq!(f.to, canonical[j]);
            let reverse_request =
                format!("1700000000\n[项目]{}\n[项目]{}\n正文", names[j], names[i]);
            let back = flight(reverse_request.as_bytes()).expect("swapped pair must fly");
            assert_eq!(back.from, canonical[j]);
            assert_eq!(back.to, canonical[i]);
            assert_eq!(f.lane, back.lane);
            assert_ne!(f.from_left, back.from_left);
            cross += 1;
        }
    }
    assert_eq!(cross, 30);
}

#[test]
fn rejects_incomplete_or_invalid_headers() {
    assert!(flight(b"1700000000\nCursor\nGrok").is_none());

    let mut bad_from = b"1700000000\n".to_vec();
    bad_from.extend_from_slice(&[0xff, 0xfe]);
    bad_from.extend_from_slice(b"\nGrok\nbody");
    assert!(flight(&bad_from).is_none());

    let mut bad_to = b"1700000000\nCursor\n".to_vec();
    bad_to.extend_from_slice(&[0xff, 0xfe]);
    bad_to.extend_from_slice(b"\nbody");
    assert!(flight(&bad_to).is_none());

    assert!(flight(b"18446744073709551616\nCursor\nGrok\nbody").is_none());

    let mut bad_body = b"1700000000\nCursor\nGrok\n".to_vec();
    bad_body.extend_from_slice(&[0xff, 0xfe, 0xfd]);
    let accepted = flight(&bad_body);
    assert!(accepted.is_some());
    let flight = accepted.unwrap();
    assert_eq!(flight.from, "cursor");
    assert_eq!(flight.to, "grok");
}
