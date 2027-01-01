mod app;
mod ui;

use app::JCamApp;
use eframe::egui;

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("JCam")
            .with_inner_size([1120.0, 740.0])
            .with_min_inner_size([720.0, 480.0]),
        ..Default::default()
    };

    eframe::run_native(
        "JCam",
        options,
        Box::new(|cc| Ok(Box::new(JCamApp::new(&cc.egui_ctx)))),
    )
}
