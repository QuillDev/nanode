fn main() {
    let root = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    println!("cargo:rerun-if-changed=target/nanode.res");
    println!("cargo:rustc-link-arg-bins={root}/target/nanode.res");
}
