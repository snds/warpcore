//! The bar over a page that isn't Warpcore's, such as a sign-in: the way back to Warpcore, in the page's own colour
//! (Sean, 2026-12-30). The shell draws it, not the page, so it's there on any page and no page can take it away.
//!
//! On a Mac it's a row over the page, as tall as Warpcore's own, so the window's buttons stay where they are. Windows
//! keeps its own title bar, with the way back in a menu under it.
use tauri::{AppHandle, WebviewWindow};

const BACK: &str = "Back to Warpcore";

/// Asks the page what colour its top is.
#[cfg(target_os = "macos")]
const PLAIN_DARK: &str = "#1e1e1e";
#[cfg(not(target_os = "macos"))]
const PLAIN_DARK: &str = "#121212";

pub type Rgb = (u8, u8, u8);

pub fn ask_color() -> String {
    include_str!("bar/top-color.js").replace("\"PLAIN_DARK\"", &format!("\"{PLAIN_DARK}\""))
}

/// The page's answer, or None for anything but three numbers a colour has.
pub fn read_color(said: &str) -> Option<Rgb> {
    serde_json::from_str(said).ok()
}

/// Whether words on this colour should be light. The sum is WCAG's, cut where black and white read equally well.
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
fn is_dark((red, green, blue): Rgb) -> bool {
    let part = |it: u8| {
        let it = f64::from(it) / 255.0;
        if it <= 0.04045 { it / 12.92 } else { ((it + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * part(red) + 0.7152 * part(green) + 0.0722 * part(blue) < 0.179
}

#[cfg(target_os = "macos")]
pub use mac::{hide, show, tint};
#[cfg(not(target_os = "macos"))]
pub use system::{hide, show, tint};

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{define_class, msg_send, sel, AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{
        NSAppearance, NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSAutoresizingMaskOptions, NSBezelStyle, NSBox, NSBoxType, NSButton, NSCellImagePosition, NSColor, NSEvent,
        NSEventModifierFlags, NSForegroundColorAttributeName, NSImage, NSTitlePosition, NSView,
    };
    use objc2_foundation::{NSData, NSMutableAttributedString, NSPoint, NSRange, NSRect, NSSize, NSString};

    /// Warpcore's top row, which the window's buttons are centred in (window.rs `BUTTONS`).
    const HEIGHT: f64 = 48.0;
    /// Clear of the window's three buttons.
    const START: f64 = 84.0;

    pub struct Inside {
        app: AppHandle,
        button: std::cell::OnceCell<Retained<NSButton>>,
    }

    define_class!(
        // SAFETY: NSBox asks nothing of its subclasses, and this one has no Drop.
        #[unsafe(super(NSBox))]
        #[thread_kind = MainThreadOnly]
        #[name = "WarpcorePageBar"]
        #[ivars = Inside]
        struct Bar;

        impl Bar {
            #[unsafe(method(backToWarpcore:))]
            fn back(&self, _sender: Option<&AnyObject>) {
                crate::window::back(&self.ivars().app);
            }

            /// Moves the window, and a double click zooms it, as a title bar does.
            #[unsafe(method(mouseDown:))]
            fn mouse_down(&self, event: &NSEvent) {
                let Some(window) = self.window() else { return };
                if event.clickCount() == 2 {
                    window.performZoom(None);
                } else {
                    window.performWindowDragWithEvent(event);
                }
            }
        }
    );

    impl Bar {
        fn new(main: MainThreadMarker, app: AppHandle, frame: NSRect) -> Retained<Self> {
            let bar = Self::alloc(main).set_ivars(Inside { app, button: std::cell::OnceCell::new() });
            // SAFETY: NSBox's own initializer, with the frame it takes.
            let bar: Retained<Self> = unsafe { msg_send![super(bar), initWithFrame: frame] };
            bar.setBoxType(NSBoxType::Custom);
            bar.setTitlePosition(NSTitlePosition::NoTitle);
            bar.setBorderWidth(0.0);
            bar.setContentViewMargins(NSSize::new(0.0, 0.0));
            bar.setFillColor(&NSColor::windowBackgroundColor());
            // Stays at the top, as wide as the window.
            bar.setAutoresizingMask(NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewMinYMargin);

            // SAFETY: the bar has the method named, and outlives the button inside it.
            let button = unsafe { NSButton::buttonWithTitle_target_action(&NSString::from_str(BACK), Some(&bar), Some(sel!(backToWarpcore:)), main) };
            button.setImage(arrow("#808080").as_deref());
            button.setImagePosition(NSCellImagePosition::ImageLeading);
            button.setImageHugsTitle(true);
            button.setBezelStyle(NSBezelStyle::AccessoryBarAction);
            button.setShowsBorderOnlyWhileMouseInside(true);
            // ⌘[, a Mac's own key for going back.
            button.setKeyEquivalent(&NSString::from_str("["));
            button.setKeyEquivalentModifierMask(NSEventModifierFlags::Command);
            button.sizeToFit();
            let size = button.frame().size;
            button.setFrameOrigin(NSPoint::new(START, ((HEIGHT - size.height) / 2.0).round()));
            bar.addSubview(&button);
            let _ = bar.ivars().button.set(button);
            bar
        }
    }

    /// The arrow, drawn in this colour. This kind of button takes no notice of a tint, and dims an image it colours itself.
    fn arrow(ink: &str) -> Option<Retained<NSImage>> {
        let drawing = include_str!("bar/arrow-back.svg").replacen("<path", &format!("<path fill=\"{ink}\""), 1);
        NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(drawing.as_bytes()))
    }

    /// Runs `then` with the web view and the view it's in, on the main thread.
    fn with_views(window: &WebviewWindow, then: impl FnOnce(&NSView, &NSView) + Send + 'static) -> tauri::Result<()> {
        window.with_webview(move |page| {
            // SAFETY: Tauri hands over its live WKWebView, an NSView, and calls this on the main thread.
            let page = unsafe { &*page.inner().cast::<NSView>() };
            // SAFETY: the superview is alive while the page is in it.
            if let Some(room) = unsafe { page.superview() } {
                then(page, &room);
            }
        })
    }

    fn bar_in(room: &NSView) -> Option<Retained<Bar>> {
        room.subviews().iter().find_map(|it| it.downcast::<Bar>().ok())
    }

    pub fn show(window: &WebviewWindow, app: &AppHandle, back: bool) -> tauri::Result<()> {
        let app = app.clone();
        with_views(window, move |page, room| {
            let Some(main) = MainThreadMarker::new() else { return };
            let all = room.bounds().size;
            let bar = bar_in(room).unwrap_or_else(|| {
                let bar = Bar::new(main, app, NSRect::new(NSPoint::new(0.0, all.height - HEIGHT), NSSize::new(all.width, HEIGHT)));
                page.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(all.width, all.height - HEIGHT)));
                room.addSubview(&bar);
                bar
            });
            if let Some(button) = bar.ivars().button.get() {
                button.setHidden(!back);
            }
        })
    }

    pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
        with_views(window, |page, room| {
            if let Some(bar) = bar_in(room) {
                bar.removeFromSuperview();
                page.setFrame(room.bounds());
            }
        })
    }

    pub fn tint(window: &WebviewWindow, color: Rgb) -> tauri::Result<()> {
        with_views(window, move |_, room| {
            let Some(bar) = bar_in(room) else { return };
            let part = |it: u8| f64::from(it) / 255.0;
            bar.setFillColor(&NSColor::colorWithSRGBRed_green_blue_alpha(part(color.0), part(color.1), part(color.2), 1.0));
            // Only the bar's: the window's would change the page's own light or dark.
            // SAFETY: AppKit's own constants.
            let name = unsafe { if is_dark(color) { NSAppearanceNameDarkAqua } else { NSAppearanceNameAqua } };
            bar.setAppearance(NSAppearance::appearanceNamed(name).as_deref());
            if let Some(button) = bar.ivars().button.get() {
                // The system's own words are see-through, too faint on a strong colour. Black or white never is.
                let (words, ink) = if is_dark(color) { (NSColor::whiteColor(), "#fff") } else { (NSColor::blackColor(), "#000") };
                let title = NSMutableAttributedString::from_attributed_nsstring(&button.attributedTitle());
                // SAFETY: a colour is what this name takes, and the range is the whole title.
                unsafe { title.addAttribute_value_range(NSForegroundColorAttributeName, &words, NSRange::new(0, title.length())) };
                button.setAttributedTitle(&title);
                button.setImage(arrow(ink).as_deref());
            }
        })
    }
}

#[cfg(not(target_os = "macos"))]
mod system {
    use super::*;
    use tauri::menu::{Menu, MenuItem};

    const ID: &str = "back-to-warpcore";

    pub fn show(window: &WebviewWindow, app: &AppHandle, back: bool) -> tauri::Result<()> {
        window.set_decorations(true)?;
        if !back {
            return window.remove_menu().map(drop);
        }
        window.set_menu(Menu::with_items(app, &[&MenuItem::with_id(app, ID, BACK, true, None::<&str>)?])?)?;
        window.on_menu_event(|window, event| {
            if event.id() == ID {
                crate::window::back(tauri::Manager::app_handle(window));
            }
        });
        Ok(())
    }

    pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
        window.remove_menu()?;
        window.set_decorations(false)
    }

    /// Windows 11 colours a title bar. Windows 10 answers no, and keeps its own.
    #[cfg(windows)]
    pub fn tint(window: &WebviewWindow, color: Rgb) -> tauri::Result<()> {
        use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR};
        let handle = window.hwnd()?.0;
        let words = if is_dark(color) { (255, 255, 255) } else { (0, 0, 0) };
        for (what, (red, green, blue)) in [(DWMWA_CAPTION_COLOR, color), (DWMWA_TEXT_COLOR, words)] {
            let value = u32::from(red) | u32::from(green) << 8 | u32::from(blue) << 16;
            // SAFETY: a live window of this app, and a COLORREF with its own size.
            unsafe { DwmSetWindowAttribute(handle.cast(), what as u32, (&raw const value).cast(), 4) };
        }
        Ok(())
    }

    #[cfg(not(windows))]
    pub fn tint(_: &WebviewWindow, _: Rgb) -> tauri::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_a_colour_from_the_page() {
        assert_eq!(read_color("[30,30,30]"), Some((30, 30, 30)));
        for said in ["null", "", "[1,2]", "[1,2,3,4]", "[256,0,0]", "\"red\"", "{\"a\":1}"] {
            assert_eq!(read_color(said), None, "{said}");
        }
    }

    #[test]
    fn words_stay_readable_on_the_pages_colour() {
        assert!(is_dark((30, 30, 30)) && is_dark((0, 60, 160)));
        assert!(!is_dark((255, 255, 255)) && !is_dark((255, 200, 0)));
        // The two the words were too faint on, seen on a Mac on 2026-12-30.
        assert!(!is_dark((255, 138, 0)) && is_dark((11, 79, 58)));
    }
}
