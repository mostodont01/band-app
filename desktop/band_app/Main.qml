import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtWebEngine

ApplicationWindow {
    id: win
    width: 1440
    height: 900
    visible: true
    title: "Band"
    color: "#0b0d10"

    readonly property color panel: "#151a20"
    readonly property color line: "#262e38"
    readonly property color textCol: "#f2f4f7"
    readonly property color muted: "#8a96a6"
    readonly property color accent: "#4aa3ff"
    property int current: 0
    /** Titles of the loaded views (used by the tests). */
    function viewTitles() {
        let out = []
        for (let i = 0; i < stack.children.length; i++)
            if (stack.children[i].objectName.startsWith("view")) out.push(String(stack.children[i].title))
        return out
    }
    function stackIndex() { return stack.currentIndex }
    function stageView() {
        for (let i = 0; i < stack.children.length; i++)
            if (stack.children[i].objectName === "view0") return stack.children[i]
        return null
    }
    readonly property var pages: [
        { name: "Stage", path: "/conductor.html", hint: "Ctrl+1" },
        { name: "Editor", path: "/editor.html", hint: "Ctrl+2" },
        { name: "Whole band", path: "/band.html", hint: "Ctrl+3" }
    ]

    // A foot pedal (PageDown) loads + starts the next song from any view.
    Shortcut {
        sequences: ["PgDown"]
        context: Qt.ApplicationShortcut
        enabled: backend.baseUrl !== ""
        onActivated: stageView().runJavaScript("window.bandApp && window.bandApp.next()")
    }
    Shortcut { sequence: "Ctrl+1"; context: Qt.ApplicationShortcut; onActivated: win.current = 0 }
    Shortcut { sequence: "Ctrl+2"; context: Qt.ApplicationShortcut; onActivated: win.current = 1 }
    Shortcut { sequence: "Ctrl+3"; context: Qt.ApplicationShortcut; onActivated: win.current = 2 }

    RowLayout {
        anchors.fill: parent
        spacing: 0

        // ---- sidebar ----
        Rectangle {
            Layout.fillHeight: true
            Layout.preferredWidth: 200
            color: win.panel

            ColumnLayout {
                anchors.fill: parent
                anchors.margins: 14
                spacing: 8

                Label {
                    text: "Band"
                    color: win.textCol
                    font.pixelSize: 26
                    font.bold: true
                    Layout.bottomMargin: 10
                }

                Repeater {
                    model: win.pages
                    delegate: Button {
                        id: nav
                        required property var modelData
                        required property int index
                        objectName: "nav" + index
                        Layout.fillWidth: true
                        Layout.preferredHeight: 46
                        enabled: backend.baseUrl !== ""
                        onClicked: win.current = index
                        contentItem: Label {
                            text: nav.modelData.name
                            color: win.current === nav.index ? "white" : win.textCol
                            font.pixelSize: 16
                            font.bold: win.current === nav.index
                            verticalAlignment: Text.AlignVCenter
                            leftPadding: 6
                        }
                        background: Rectangle {
                            radius: 8
                            color: win.current === nav.index ? win.accent : (nav.hovered ? "#1d2530" : "transparent")
                        }
                        ToolTip.visible: hovered
                        ToolTip.text: nav.modelData.hint
                    }
                }

                Item { Layout.fillHeight: true }

                Label {
                    text: "Players open"
                    color: win.muted
                    visible: backend.players.length > 0
                }
                Image {
                    Layout.fillWidth: true
                    Layout.preferredHeight: width
                    source: backend.qr
                    visible: backend.qr !== ""
                    fillMode: Image.PreserveAspectFit
                    smooth: false
                }
                Repeater {
                    model: backend.players
                    delegate: Label {
                        required property string modelData
                        text: modelData.replace("http://", "")
                        color: win.textCol
                        font.pixelSize: 13
                        Layout.fillWidth: true
                        elide: Text.ElideRight
                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: backend.copy(parent.modelData)
                        }
                        ToolTip.visible: hoverHandler.hovered
                        ToolTip.text: "Click to copy"
                        HoverHandler { id: hoverHandler }
                    }
                }
                Label {
                    text: "PageDown = next song"
                    color: win.muted
                    font.pixelSize: 12
                    Layout.topMargin: 6
                }
            }
        }

        // ---- views ----
        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            Column {
                anchors.centerIn: parent
                spacing: 12
                visible: backend.baseUrl === ""
                BusyIndicator { anchors.horizontalCenter: parent.horizontalCenter; running: backend.error === "" }
                Label {
                    objectName: "statusLabel"
                    text: backend.error !== "" ? backend.error : "Starting the band server…"
                    color: backend.error !== "" ? "#ff5a4f" : win.muted
                    font.pixelSize: 16
                    width: 600
                    wrapMode: Text.Wrap
                    horizontalAlignment: Text.AlignHCenter
                }
            }

            StackLayout {
                id: stack
                objectName: "stack"
                anchors.fill: parent
                currentIndex: win.current
                visible: backend.baseUrl !== ""

                Repeater {
                    model: win.pages
                    delegate: WebEngineView {
                        required property var modelData
                        required property int index
                        objectName: "view" + index
                        url: backend.baseUrl !== "" ? backend.baseUrl + modelData.path : "about:blank"
                        settings.playbackRequiresUserGesture: false
                        settings.focusOnNavigationEnabled: true
                        backgroundColor: "#0b0d10"
                        onPermissionRequested: (permission) => permission.grant()
                    }
                }
            }
        }
    }
}
