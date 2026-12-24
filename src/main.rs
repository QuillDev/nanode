#![windows_subsystem = "windows"]

use std::sync::mpsc;
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{w, Interface, HSTRING, PCWSTR, PWSTR},
    Win32::{
        Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Gdi::*,
        System::{Com::*, LibraryLoader::GetModuleHandleW},
        UI::{HiDpi::*, Shell::*, WindowsAndMessaging::*},
    },
};

const HOME: &str = concat!(env!("NANODE_ORIGIN"), "/desktop/v1/");
const SCRIPT: &str = concat!(env!("NANODE_ORIGIN"), "/desktop/v1/worker.js");
const API: &str = concat!(env!("NANODE_ORIGIN"), "/render/v1/");
const CLASS: PCWSTR = w!("nanodeWorkerV1");
const TITLE: PCWSTR = w!("nanode");
const ICON: PCWSTR = PCWSTR(1 as _);
const WM_TRAY: u32 = WM_APP;
const OPEN: usize = 1;
const QUIT: usize = 2;

fn main() {
    unsafe {
        if let Ok(existing) = FindWindowW(CLASS, TITLE) {
            let _ = ShowWindow(existing, SW_RESTORE);
            let _ = SetForegroundWindow(existing);
            return;
        }
        if run().is_err() {
            MessageBoxW(None, w!("nanode couldn't start. Check that Microsoft Edge WebView2 Runtime is installed, then reopen the app."), TITLE, MB_ICONERROR);
        }
    }
}

// The worker receives only a boolean. No window titles, processes or keyboard activity.
unsafe fn fullscreen(own: HWND) -> bool {
    if matches!(
        SHQueryUserNotificationState(),
        Ok(QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE | QUNS_BUSY)
    ) {
        return true;
    }
    let window = GetForegroundWindow();
    if window.is_invalid()
        || window == own
        || window == GetDesktopWindow()
        || window == GetShellWindow()
    {
        return false;
    }
    let mut class = [0; 64];
    let len = GetClassNameW(window, &mut class) as usize;
    if matches!(
        String::from_utf16_lossy(&class[..len]).as_str(),
        "WorkerW" | "Progman" | "Shell_TrayWnd"
    ) {
        return false;
    }
    let mut r = RECT::default();
    let monitor = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if GetWindowRect(window, &mut r).is_err() || !GetMonitorInfoW(monitor, &mut info).as_bool() {
        return false;
    }
    let m = info.rcMonitor;
    r.left <= m.left
        && r.right >= m.right
        && r.top <= m.top
        && r.bottom >= m.bottom
        && (GetWindowLongW(window, GWL_STYLE) as u32 & WS_CAPTION.0 == 0 || r == m)
}

unsafe fn tray(hwnd: HWND, action: NOTIFY_ICON_MESSAGE) -> bool {
    let mut data = NOTIFYICONDATAW {
        cbSize: size_of::<NOTIFYICONDATAW>() as u32,
        hWnd: hwnd,
        uID: 1,
        uFlags: NIF_ICON | NIF_MESSAGE | NIF_TIP,
        uCallbackMessage: WM_TRAY,
        hIcon: icon(SM_CXSMICON).unwrap_or_default(),
        ..Default::default()
    };
    for (to, from) in data.szTip.iter_mut().zip("nanode".encode_utf16()) {
        *to = from;
    }
    Shell_NotifyIconW(action, &data).as_bool()
}

unsafe fn icon(size: SYSTEM_METRICS_INDEX) -> Result<HICON> {
    let px = GetSystemMetrics(size);
    let instance = HINSTANCE(GetModuleHandleW(None)?.0);
    let handle = LoadImageW(Some(instance), ICON, IMAGE_ICON, px, px, LR_SHARED)?;
    Ok(HICON(handle.0))
}

unsafe fn open(hwnd: HWND) {
    let _ = ShowWindow(hwnd, SW_RESTORE);
    let _ = SetForegroundWindow(hwnd);
}

unsafe fn menu(hwnd: HWND) -> Result<()> {
    let menu = CreatePopupMenu()?;
    AppendMenuW(menu, MF_STRING, OPEN, w!("Open nanode"))?;
    AppendMenuW(menu, MF_STRING, QUIT, w!("Quit"))?;
    let mut at = POINT::default();
    GetCursorPos(&mut at)?;
    // Without focus the menu would stay open when you click elsewhere.
    let _ = SetForegroundWindow(hwnd);
    let _ = TrackPopupMenu(menu, TPM_RIGHTBUTTON, at.x, at.y, None, hwnd, None);
    Ok(DestroyMenu(menu)?)
}

unsafe extern "system" fn procedure(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        // Keep working in the tray. If there is no tray icon to come back from, minimize instead.
        WM_CLOSE => {
            let hide = tray(hwnd, NIM_MODIFY) || tray(hwnd, NIM_ADD);
            let _ = ShowWindow(hwnd, if hide { SW_HIDE } else { SW_MINIMIZE });
        }
        WM_TRAY => match lp.0 as u32 {
            WM_LBUTTONUP => open(hwnd),
            WM_RBUTTONUP => {
                let _ = menu(hwnd);
            }
            _ => {}
        },
        WM_COMMAND if wp.0 == OPEN => open(hwnd),
        WM_COMMAND if wp.0 == QUIT => {
            let _ = DestroyWindow(hwnd);
        }
        WM_DESTROY => {
            tray(hwnd, NIM_DELETE);
            PostQuitMessage(0);
        }
        // Explorer drops tray icons when it restarts.
        _ if msg == RegisterWindowMessageW(w!("TaskbarCreated")) => {
            tray(hwnd, NIM_ADD);
        }
        _ => return DefWindowProcW(hwnd, msg, wp, lp),
    }
    LRESULT(0)
}

unsafe fn window() -> Result<HWND> {
    let instance = HINSTANCE(GetModuleHandleW(None)?.0);
    let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    let class = WNDCLASSW {
        hInstance: instance,
        lpszClassName: CLASS,
        lpfnWndProc: Some(procedure),
        hCursor: LoadCursorW(None, IDC_ARROW)?,
        hIcon: icon(SM_CXICON)?,
        hbrBackground: GetSysColorBrush(COLOR_WINDOW),
        ..Default::default()
    };
    RegisterClassW(&class);
    let dpi = GetDpiForSystem();
    let px = |n: i32| n * dpi as i32 / 96;
    let style = WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN;
    let mut r = RECT {
        right: px(394),
        bottom: px(476),
        ..Default::default()
    };
    AdjustWindowRectExForDpi(&mut r, style, false, Default::default(), dpi)?;
    let hwnd = CreateWindowExW(
        Default::default(),
        CLASS,
        TITLE,
        style,
        CW_USEDEFAULT,
        CW_USEDEFAULT,
        r.right - r.left,
        r.bottom - r.top,
        None,
        None,
        Some(instance),
        None,
    )?;
    Ok(hwnd)
}

unsafe fn browser(hwnd: HWND) -> Result<(ICoreWebView2Environment, ICoreWebView2Controller)> {
    let mut profile =
        std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or(Error::TaskCanceled)?);
    profile.push("nanode\\WebView");
    let folder = HSTRING::from(profile.as_os_str());
    let options: ICoreWebView2EnvironmentOptions = CoreWebView2EnvironmentOptions::default().into();
    options.SetAdditionalBrowserArguments(w!("--force-high-performance-gpu --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"))?;
    let (tx, rx) = mpsc::channel();
    CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
        Box::new(move |handler| {
            Ok(CreateCoreWebView2EnvironmentWithOptions(
                PCWSTR::null(),
                &folder,
                &options,
                &handler,
            )?)
        }),
        Box::new(move |status, env| {
            status?;
            let _ = tx.send(env);
            Ok(())
        }),
    )?;
    let env = rx.recv().ok().flatten().ok_or(Error::TaskCanceled)?;
    let creator = env.clone();
    let (tx, rx) = mpsc::channel();
    CreateCoreWebView2ControllerCompletedHandler::wait_for_async_operation(
        Box::new(move |handler| Ok(creator.CreateCoreWebView2Controller(hwnd, &handler)?)),
        Box::new(move |status, controller| {
            status?;
            let _ = tx.send(controller);
            Ok(())
        }),
    )?;
    let controller = rx.recv().ok().flatten().ok_or(Error::TaskCanceled)?;
    controller
        .cast::<ICoreWebView2Controller4>()?
        .SetAllowExternalDrop(false)?;
    let mut rect = RECT::default();
    GetClientRect(hwnd, &mut rect)?;
    controller.SetBounds(rect)?;
    controller.SetIsVisible(true)?;
    Ok((env, controller))
}

unsafe fn configure(env: ICoreWebView2Environment, view: &ICoreWebView2) -> Result<()> {
    let settings = view.Settings()?;
    settings.SetAreHostObjectsAllowed(false)?;
    settings.SetAreDevToolsEnabled(false)?;
    settings.SetAreDefaultContextMenusEnabled(false)?;
    settings.SetAreDefaultScriptDialogsEnabled(false)?;
    settings.SetIsStatusBarEnabled(false)?;
    settings.SetIsZoomControlEnabled(false)?;
    settings
        .cast::<ICoreWebView2Settings3>()?
        .SetAreBrowserAcceleratorKeysEnabled(false)?;
    let autofill = settings.cast::<ICoreWebView2Settings4>()?;
    autofill.SetIsPasswordAutosaveEnabled(false)?;
    autofill.SetIsGeneralAutofillEnabled(false)?;
    let mut token = 0;
    view.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(|_, a| {
            if let Some(a) = a {
                a.SetHandled(true)?;
            }
            Ok(())
        })),
        &mut token,
    )?;
    view.add_PermissionRequested(
        &PermissionRequestedEventHandler::create(Box::new(|_, a| {
            if let Some(a) = a {
                a.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
            }
            Ok(())
        })),
        &mut token,
    )?;
    view.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
        &DownloadStartingEventHandler::create(Box::new(|_, a| {
            if let Some(a) = a {
                a.SetCancel(true)?;
            }
            Ok(())
        })),
        &mut token,
    )?;
    view.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(move |_, a| {
            if let Some(a) = a {
                let mut p = PWSTR::null();
                a.Uri(&mut p)?;
                if take_pwstr(p) != HOME {
                    a.SetCancel(true)?;
                }
            }
            Ok(())
        })),
        &mut token,
    )?;
    // Serve both executable resources from this binary, not the queue server.
    view.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
    let resources = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut p = PWSTR::null();
        args.Request()?.Uri(&mut p)?;
        let uri = take_pwstr(p);
        let (bytes, mime): (&[u8], &str) = match uri.as_str() {
            HOME => (
                include_bytes!("../app/index.html"),
                "text/html; charset=utf-8",
            ),
            SCRIPT => (
                include_bytes!("../target/web/worker.js"),
                "text/javascript; charset=utf-8",
            ),
            url if matches!(
                url.strip_prefix(API),
                Some(
                    "hello"
                        | "next"
                        | "busy"
                        | "paused"
                        | "fullscreen"
                        | "finish"
                        | "fail"
                        | "model.vrm"
                )
            ) =>
            {
                return Ok(())
            }
            url if url.starts_with("blob:") || url.starts_with("data:") => return Ok(()),
            _ => {
                return args.SetResponse(&env.CreateWebResourceResponse(
                    None,
                    403,
                    w!("Blocked"),
                    PCWSTR::null(),
                )?)
            }
        };
        let headers = HSTRING::from(format!("Content-Type: {mime}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer"));
        let stream = SHCreateMemStream(Some(bytes)).ok_or(windows::core::Error::from(
            windows::Win32::Foundation::E_OUTOFMEMORY,
        ))?;
        args.SetResponse(&env.CreateWebResourceResponse(&stream, 200, w!("OK"), &headers)?)
    }));
    view.add_WebResourceRequested(&resources, &mut token)?;
    Ok(())
}

unsafe fn run() -> Result<()> {
    CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
    let hwnd = window()?;
    let (env, controller) = browser(hwnd)?;
    let view = controller.CoreWebView2()?;
    configure(env, &view)?;
    view.Navigate(&HSTRING::from(HOME))?;
    let _ = ShowWindow(hwnd, SW_SHOW);
    tray(hwnd, NIM_ADD);
    if SetTimer(Some(hwnd), 1, 750, None) == 0 {
        return Err(Error::TaskCanceled);
    }
    let mut msg = MSG::default();
    while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
        if msg.hwnd == hwnd && msg.message == WM_TIMER && msg.wParam.0 == 1 {
            let _ = view.PostWebMessageAsJson(if fullscreen(hwnd) {
                w!("true")
            } else {
                w!("false")
            });
            continue;
        }
        let _ = TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    controller.Close()?;
    Ok(())
}
