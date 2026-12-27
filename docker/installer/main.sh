# The flags and the order of everything.

usage() {
  cat <<'USAGE'
usage: install.sh [--dir DIR] [--bundle FILE] [--yes] [answers]

It asks what the flags don't answer. With --yes, or without a terminal, it
asks nothing: what is missing gets its default, or is named before anything
changes.

  --site-name NAME            the name shown on every page (YATO Judge)
  --access lan|internet|both  who uses the site: people on the school network,
                              on the internet, or both (internet)
  --domain NAME               the site's name; with --access lan it can be the
                              server's address
  --lan-address ADDRESS       this server's address on the school network
  --public-address ADDRESS    its address on the internet
  --timezone ZONE             for contest times, such as Asia/Taipei
  --owner-username NAME       the owner account; its password comes from the
  --owner-email ADDRESS       variable YATO_OWNER_PASSWORD, never from a flag
  --tls KIND                  where the HTTPS certificate comes from:
      internal                  made on this server, for --access lan
      auto                      Let's Encrypt, or the authority in --acme-ca
      files                     the files in --cert and --key
      proxy                     another web server in front of YATO
  --acme-ca URL               another authority's directory address
  --eab-kid ID                its key ID; the key comes from YATO_EAB_HMAC
  --cert FILE --key FILE      the certificate with its chain, and its key
  --proxy-address ADDRESS     where that other web server is (127.0.0.1)
  --dir DIR                   where YATO is installed (/opt/yato)
  --bundle FILE               a downloaded release instead of the newest one
USAGE
}

parse_flags() {
  while [ $# -gt 0 ]; do
    case $1 in
      --dir) [ $# -ge 2 ] || die '--dir needs a value'; install_dir=${2:-$install_dir}; shift 2 ;;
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
      --timezone) [ $# -ge 2 ] || die '--timezone needs a value'; f_timezone=$2; shift 2 ;;
      --owner-username) [ $# -ge 2 ] || die '--owner-username needs a value'; f_owner_username=$2; shift 2 ;;
      --owner-email) [ $# -ge 2 ] || die '--owner-email needs a value'; f_owner_email=$2; shift 2 ;;
      --help|-h) usage; exit 0 ;;
      --) shift; break ;;
      -*) die "unknown flag $1; try --help" ;;
      *) die "unexpected argument $1; try --help" ;;
    esac
  done
  [ $# -eq 0 ] || die "unexpected argument $1; try --help"
  # From the root: systemd and the shown commands use it from other folders.
  no_odd_keys "$install_dir" || die "--dir: $why"
  install_dir=$(typed_path "$install_dir")
  install_dir=${install_dir%/}
  case $install_dir in
    '') die "--dir: YATO can't be installed in / itself. Choose a folder, such as /srv." ;;
    *:*) die "--dir: Docker can't use a folder with a colon in its name." ;;
  esac
  env_file=$install_dir/yato/.env.production
}

# Everything before Enter on the review screen. It only looks and asks.
prepare() {
  no_input
  start_up
  parse_flags "$@"
  say "YATO Judge $version"
  say ''
  become_admin
  open_terminal
  look_for_site
  check_server
  collect_answers
  review
}

main() {
  case ${0##*/}/${1:-} in
    yato/*|yato.sh/*|*/status|*/logs|*/help) yato_command "$@"; return ;;
  esac
  prepare "$@"
  install_site
  finish
}

main "$@"
