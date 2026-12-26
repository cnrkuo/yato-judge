# The flags and the order of everything.

usage() {
  cat <<'USAGE'
usage: install.sh [--dir DIR] [--bundle FILE] [--yes] [question flags]

Questions and their flags:
  --site-name NAME            Display name, default: YATO Judge
  --access internet|lan|both  Who reaches the site, default: internet
  --domain NAME               Public or school DNS name; for lan, the LAN
                              address means no name
  --public-address ADDR       Public address the name points at (detected)
  --lan-address ADDR          LAN address the name points at (detected)
  --tls auto|files|proxy|internal
                              HTTPS: ACME, a kept-current certificate pair,
                              another proxy, or Caddy's own CA
  --acme-ca URL               ACME directory URL, for --tls auto
  --eab-kid ID                External Account Binding key id, for --tls auto
  --cert FILE --key FILE      Certificate chain and key, for --tls files
  --proxy-address ADDR        The proxy that terminates TLS, for --tls proxy

--yes takes every default. Without a readable terminal every answer must
come from its flag. The EAB HMAC is never a flag: it comes from
YATO_EAB_HMAC or its prompt, and is stored in .env.production only.
USAGE
}

parse_flags() {
  while [ $# -gt 0 ]; do
    case $1 in
      --dir) [ $# -ge 2 ] || die '--dir needs a value'; install_dir=$2; shift 2 ;;
      --bundle) [ $# -ge 2 ] || die '--bundle needs a value'; bundle=$2; shift 2 ;;
      --yes) yes=1; shift ;;
      --site-name) [ $# -ge 2 ] || die '--site-name needs a value'; f_site_name=$2; shift 2 ;;
      --access) [ $# -ge 2 ] || die '--access needs a value'; f_access=$2; shift 2 ;;
      --domain) [ $# -ge 2 ] || die '--domain needs a value'; f_domain=$2; shift 2 ;;
      --public-address) [ $# -ge 2 ] || die '--public-address needs a value'; f_public_address=$2; shift 2 ;;
      --lan-address) [ $# -ge 2 ] || die '--lan-address needs a value'; f_lan_address=$2; shift 2 ;;
      --tls) [ $# -ge 2 ] || die '--tls needs a value'; f_tls=$2; shift 2 ;;
      --acme-ca) [ $# -ge 2 ] || die '--acme-ca needs a value'; f_acme_ca=$2; shift 2 ;;
      --eab-kid) [ $# -ge 2 ] || die '--eab-kid needs a value'; f_eab_kid=$2; shift 2 ;;
      --cert) [ $# -ge 2 ] || die '--cert needs a value'; f_cert=$2; shift 2 ;;
      --key) [ $# -ge 2 ] || die '--key needs a value'; f_key=$2; shift 2 ;;
      --proxy-address) [ $# -ge 2 ] || die '--proxy-address needs a value'; f_proxy_address=$2; shift 2 ;;
      --help|-h) usage; exit 0 ;;
      --) shift; break ;;
      -*) die "unknown flag $1; try --help" ;;
      *) die "unexpected argument $1; try --help" ;;
    esac
  done
  [ $# -eq 0 ] || die "unexpected argument $1; try --help"
  env_file=$install_dir/yato/.env.production
}

main() {
  start_up
  parse_flags "$@"
  become_admin
  look_for_site
  check_server
  if [ "$site_state" = installed ]; then upgrade=1; fi
  fetch_bundle
  if [ -n "$upgrade" ]; then confirm_backup; fi
  ensure_docker
  apply_kernel_setting
  unpack_bundle
  prepare_env
  configure_site
  configure_access
  configure_tls
  write_units
  start_stack
  finish
}

main "$@"
