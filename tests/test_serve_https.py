import socket
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock

import pytest

from scripts import serve


@pytest.mark.parametrize("offline", [False, True])
def test_lan_ip_uses_current_route_and_always_closes_socket(monkeypatch, offline):
    connection = MagicMock()
    connection.__enter__.return_value = connection
    connection.getsockname.return_value = ("192.168.10.42", 12345)
    if offline:
        connection.connect.side_effect = OSError("network unavailable")
    factory = Mock(return_value=connection)
    monkeypatch.setattr(serve.socket, "socket", factory)

    assert serve.get_lan_ip() == ("127.0.0.1" if offline else "192.168.10.42")
    factory.assert_called_once_with(socket.AF_INET, socket.SOCK_DGRAM)
    connection.connect.assert_called_once_with(("192.0.2.1", 80))
    connection.__exit__.assert_called_once()


def test_environment_allows_only_current_lan_and_local_origins(monkeypatch, tmp_path):
    monkeypatch.setattr(serve, "DATA_DIR", tmp_path)
    monkeypatch.setattr(serve, "get_ai_internal_key", lambda: "test-internal-key")
    monkeypatch.setenv("WEB_ORIGIN", "*")
    monkeypatch.setenv("PKMLENS_HTTPS", "1")

    env = serve.setup_env("192.168.10.42")

    assert set(env["WEB_ORIGIN"].split(",")) == {
        f"{scheme}://{host}:{port}"
        for scheme, port in [("http", 5173), ("https", 5443)]
        for host in ["127.0.0.1", "localhost", "192.168.10.42"]
    }
    assert env["PKMLENS_HTTPS"] == "0"
    assert env["DATABASE_URL"] == f"sqlite:///{(tmp_path / 'pkmlens.db').as_posix()}"
    assert env["AI_URL"] == "http://127.0.0.1:8101"
    assert {5173, 5443, 8100, 8101}.issubset(serve.PORTS.values())


def test_https_health_uses_supplied_trust_context_and_closes_response(monkeypatch):
    response = MagicMock()
    response.__enter__.return_value.status = 200
    opener = Mock(return_value=response)
    monkeypatch.setattr(serve.urllib.request, "urlopen", opener)
    context = object()

    assert serve.poll_health("https://192.168.10.42:5443", context=context)
    assert opener.call_args.args[0].full_url == "https://192.168.10.42:5443"
    assert opener.call_args.kwargs["context"] is context
    response.__exit__.assert_called_once()


@pytest.mark.parametrize("owned", [False, True])
def test_https_listener_discovery_keeps_process_ownership(monkeypatch, tmp_path, owned):
    project = tmp_path / "PkmLens"
    process = Mock()
    process.cwd.return_value = str(project if owned else tmp_path / "other-project")
    connection = SimpleNamespace(status="LISTEN", laddr=SimpleNamespace(port=5443), pid=101)
    processes = SimpleNamespace(net_connections=lambda **_: [connection], Process=lambda _: process,
                                NoSuchProcess=ProcessLookupError, AccessDenied=PermissionError)
    monkeypatch.setattr(serve, "ROOT", project)
    monkeypatch.setattr(serve, "psutil", processes)

    listeners = serve.find_pkmlens_processes()

    assert len(listeners) == 1
    assert listeners[0]["port"] == 5443 and listeners[0]["is_pkm"] is owned
    process.terminate.assert_not_called()


@pytest.fixture
def launcher(monkeypatch, tmp_path):
    monkeypatch.setattr(serve, "ROOT", tmp_path)
    monkeypatch.setattr(serve, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(serve, "get_ai_internal_key", lambda: "test-internal-key")
    monkeypatch.setattr(serve, "get_lan_ip", lambda: "192.168.10.42")
    monkeypatch.setattr(serve.os, "chdir", lambda _: None)
    monkeypatch.setattr(serve.sys, "argv", ["serve.py"])
    monkeypatch.setenv("PSModulePath", "parent-powershell-7-modules")
    monkeypatch.setattr(serve.threading, "Thread", Mock())
    monkeypatch.setattr(serve.time, "sleep", lambda _: None)
    monkeypatch.setattr(serve.signal, "signal", lambda *_: None)
    run = Mock(return_value=SimpleNamespace(returncode=0))
    popen = Mock(side_effect=lambda *_, **__: Mock(poll=Mock(return_value=0)))
    ports = Mock(return_value=True)
    health = Mock(return_value=True)
    trust = Mock(return_value=object())
    browser = Mock()
    monkeypatch.setattr(serve.subprocess, "run", run)
    monkeypatch.setattr(serve.subprocess, "Popen", popen)
    monkeypatch.setattr(serve, "check_ports_available", ports)
    monkeypatch.setattr(serve, "poll_health", health)
    monkeypatch.setattr(serve.ssl, "create_default_context", trust)
    monkeypatch.setattr(serve.webbrowser, "open", browser)
    return SimpleNamespace(run=run, popen=popen, ports=ports, health=health,
                           trust=trust, browser=browser, root=tmp_path)


def test_launcher_starts_https_and_opens_the_current_ip_url(launcher, capsys):
    with pytest.raises(SystemExit) as stopped:
        serve.main()
    assert stopped.value.code == 0

    certificate_command = launcher.run.call_args_list[0].args[0]
    assert any(str(part).endswith("setup-lan-https.ps1") for part in certificate_command)
    assert certificate_command[-2:] == ["-LanIp", "192.168.10.42"]
    assert all(key.upper() != "PSMODULEPATH" for key in launcher.run.call_args_list[0].kwargs["env"])
    assert len(launcher.popen.call_args_list) == 4
    web_calls = [call for call in launcher.popen.call_args_list if call.args[0][0] == "node"]
    assert len(web_calls) == 2
    for call, port, https in zip(web_calls, [5173, 5443], ["0", "1"]):
        assert call.args[0] == ["node", str(launcher.root / "node_modules/vite/bin/vite.js"),
                                "--host", "0.0.0.0", "--port", str(port), "--strictPort"]
        assert call.kwargs["env"]["PKMLENS_HTTPS"] == https
        assert "https://192.168.10.42:5443" in call.kwargs["env"]["WEB_ORIGIN"]
    launcher.trust.assert_called_once_with(
        cafile=str(launcher.root / "data/lan/tls/pkmlens-local-ca.pem"))
    assert any(call.args[0] == "https://192.168.10.42:5443"
               and call.kwargs.get("context") is launcher.trust.return_value
               for call in launcher.health.call_args_list)
    launcher.browser.assert_called_once_with("https://192.168.10.42:5443")
    output = capsys.readouterr().out
    assert "https://192.168.10.42:5443" in output
    assert "http://192.168.10.42:5173/pkmlens-local-ca.cer" in output


@pytest.mark.parametrize("failure", [1, OSError("powershell unavailable")])
def test_certificate_failure_preserves_running_services(launcher, failure):
    if isinstance(failure, OSError):
        launcher.run.side_effect = failure
    else:
        launcher.run.return_value.returncode = failure
    with pytest.raises(SystemExit) as stopped:
        serve.main()
    assert stopped.value.code == 1
    launcher.ports.assert_not_called()
    launcher.popen.assert_not_called()
    launcher.browser.assert_not_called()
    assert launcher.run.call_count == 1


@pytest.mark.parametrize("relative_script", [False, True])
def test_stop_targets_owned_supervisor_arguments_not_shell_command_text(monkeypatch, tmp_path, relative_script):
    project = tmp_path / "PkmLens"
    script = "scripts/serve.py" if relative_script else str(project / "scripts/serve.py")
    shell = Mock(info={"pid": 100, "cmdline": ["powershell.exe", "-Command", "python scripts/serve.py"]})
    supervisor = Mock(info={"pid": 101, "cmdline": ["python.exe", script]})
    foreign = Mock(info={"pid": 102, "cmdline": ["python.exe", script]})
    redirector = Mock(info={"pid": 103, "cmdline": ["python.exe", script]})
    shell.cwd.return_value = supervisor.cwd.return_value = str(project)
    redirector.cwd.return_value = str(project)
    foreign.cwd.return_value = str(tmp_path / "other-project")
    processes = SimpleNamespace(process_iter=lambda _: [shell, supervisor, foreign, redirector],
                                Process=lambda _: SimpleNamespace(parents=lambda: [SimpleNamespace(pid=103)]),
                                wait_procs=Mock(), NoSuchProcess=ProcessLookupError,
                                AccessDenied=PermissionError)
    monkeypatch.setattr(serve, "ROOT", project)
    monkeypatch.setattr(serve, "psutil", processes)
    monkeypatch.setattr(serve.os, "getpid", lambda: 99)
    monkeypatch.setattr(serve, "find_pkmlens_processes", lambda: [])

    assert serve.stop_pkmlens_services()
    supervisor.terminate.assert_called_once()
    processes.wait_procs.assert_called_once_with([supervisor], timeout=2)
    shell.terminate.assert_not_called()
    foreign.terminate.assert_not_called()
    redirector.terminate.assert_not_called()
